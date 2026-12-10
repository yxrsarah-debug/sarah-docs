// SQLite via Node's built-in driver (node:sqlite): zero native deps, one file.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export type Role = "owner" | "editor" | "viewer";
export type User = { id: number; name: string; email: string };
export type DocRow = {
  id: number;
  title: string;
  content: string; // sanitized HTML produced by the TipTap editor
  owner_id: number;
  version: number; // incremented on every save; used to detect conflicting edits
  ydoc: Uint8Array | null; // Yjs CRDT state for real-time editing (null until first opened live)
  created_at: string;
  updated_at: string;
};

export type SuggestionStatus = "pending" | "accepted" | "rejected" | "stale";
export type Suggestion = {
  id: number; document_id: number; original: string; replacement: string; reason: string; category: string;
  status: SuggestionStatus; created_by: number; resolved_by: number | null; created_at: string; resolved_at: string | null;
};

export const SEED_USERS: Omit<User, "id">[] = [
  { name: "Alice Chen", email: "alice@ajaia.test" },
  { name: "Bob Martinez", email: "bob@ajaia.test" },
  { name: "Carol Singh", email: "carol@ajaia.test" },
];

export function openDb(file = process.env.DB_PATH ?? "./data/app.db") {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      owner_id INTEGER NOT NULL REFERENCES users(id),
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS document_shares (
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (document_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_shares_user ON document_shares(user_id);
    CREATE TABLE IF NOT EXISTS ai_suggestions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      original TEXT NOT NULL,
      replacement TEXT NOT NULL,
      reason TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'stale')),
      created_by INTEGER NOT NULL REFERENCES users(id),
      resolved_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sugg_doc ON ai_suggestions(document_id, status);
  `);
  // Migration for databases created before real-time editing existed.
  const cols = db.prepare("PRAGMA table_info(documents)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "ydoc")) db.exec("ALTER TABLE documents ADD COLUMN ydoc BLOB");

  const insert = db.prepare("INSERT OR IGNORE INTO users (name, email) VALUES (?, ?)");
  for (const u of SEED_USERS) insert.run(u.name, u.email);
  return db;
}
export type Db = ReturnType<typeof openDb>;

export function makeRepo(db: Db) {
  const one = <T>(sql: string, ...args: (string | number)[]) => db.prepare(sql).get(...args) as T | undefined;
  const all = <T>(sql: string, ...args: (string | number)[]) => db.prepare(sql).all(...args) as T[];

  return {
    users: () => all<User>("SELECT id, name, email FROM users ORDER BY id"),
    userById: (id: number) => one<User>("SELECT id, name, email FROM users WHERE id = ?", id),
    userByEmail: (email: string) => one<User>("SELECT id, name, email FROM users WHERE email = ? COLLATE NOCASE", email),

    /** The caller's role on a document, or null if they have no access. */
    roleFor(docId: number, userId: number): Role | null {
      const doc = one<{ owner_id: number }>("SELECT owner_id FROM documents WHERE id = ?", docId);
      if (!doc) return null;
      if (doc.owner_id === userId) return "owner";
      return one<{ role: Role }>("SELECT role FROM document_shares WHERE document_id = ? AND user_id = ?", docId, userId)?.role ?? null;
    },

    getDoc: (id: number) => one<DocRow>("SELECT * FROM documents WHERE id = ?", id),

    listOwned: (userId: number) =>
      all<DocRow & { share_count: number }>(
        `SELECT d.id, d.title, d.owner_id, d.version, d.created_at, d.updated_at,
                (SELECT COUNT(*) FROM document_shares s WHERE s.document_id = d.id) AS share_count
         FROM documents d WHERE d.owner_id = ? ORDER BY d.updated_at DESC, d.id DESC`,
        userId,
      ),

    listShared: (userId: number) =>
      all<DocRow & { role: Role; owner_name: string }>(
        `SELECT d.id, d.title, d.owner_id, d.version, d.created_at, d.updated_at, s.role, u.name AS owner_name
         FROM document_shares s JOIN documents d ON d.id = s.document_id JOIN users u ON u.id = d.owner_id
         WHERE s.user_id = ? ORDER BY d.updated_at DESC, d.id DESC`,
        userId,
      ),

    createDoc(ownerId: number, title: string, content: string) {
      const r = db.prepare("INSERT INTO documents (title, content, owner_id) VALUES (?, ?, ?)").run(title, content, ownerId);
      return Number(r.lastInsertRowid);
    },

    /** Optimistic concurrency: only writes if baseVersion still matches. Returns false on conflict. */
    updateDoc(id: number, baseVersion: number, patch: { title?: string; content?: string }) {
      const sets = ["version = version + 1", "updated_at = datetime('now')"];
      const args: (string | number)[] = [];
      if (patch.title !== undefined) { sets.push("title = ?"); args.push(patch.title); }
      if (patch.content !== undefined) { sets.push("content = ?", "ydoc = NULL"); args.push(patch.content); }
      const r = db.prepare(`UPDATE documents SET ${sets.join(", ")} WHERE id = ? AND version = ?`).run(...args, id, baseVersion);
      return r.changes > 0;
    },

    /** Persist live-collaboration state: the CRDT blob plus an HTML snapshot for everything else. */
    storeCollabState(id: number, ydoc: Uint8Array, html: string) {
      db.prepare("UPDATE documents SET ydoc = ?, content = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?").run(ydoc, html, id);
    },

    /** Title-only rename. Not version-checked: live edits bump the version constantly. */
    renameDoc(id: number, title: string) {
      db.prepare("UPDATE documents SET title = ?, updated_at = datetime('now') WHERE id = ?").run(title, id);
    },

    deleteDoc: (id: number) => db.prepare("DELETE FROM documents WHERE id = ?").run(id),

    shares: (docId: number) =>
      all<{ user_id: number; name: string; email: string; role: Role }>(
        `SELECT s.user_id, u.name, u.email, s.role FROM document_shares s JOIN users u ON u.id = s.user_id
         WHERE s.document_id = ? ORDER BY u.name`,
        docId,
      ),

    upsertShare: (docId: number, userId: number, role: "editor" | "viewer") =>
      db
        .prepare(
          `INSERT INTO document_shares (document_id, user_id, role) VALUES (?, ?, ?)
           ON CONFLICT(document_id, user_id) DO UPDATE SET role = excluded.role`,
        )
        .run(docId, userId, role),

    /** Replace any still-pending suggestions with a fresh review (resolved ones are kept as history). */
    replacePendingSuggestions(docId: number, userId: number, items: { original: string; replacement: string; reason: string; category: string }[]) {
      db.prepare("DELETE FROM ai_suggestions WHERE document_id = ? AND status = 'pending'").run(docId);
      const ins = db.prepare("INSERT INTO ai_suggestions (document_id, original, replacement, reason, category, created_by) VALUES (?, ?, ?, ?, ?, ?)");
      for (const it of items) ins.run(docId, it.original, it.replacement, it.reason, it.category, userId);
    },
    suggestions: (docId: number) => all<Suggestion>("SELECT * FROM ai_suggestions WHERE document_id = ? ORDER BY id", docId),
    resolveSuggestion(docId: number, id: number, status: Exclude<SuggestionStatus, "pending">, userId: number) {
      return db
        .prepare("UPDATE ai_suggestions SET status = ?, resolved_by = ?, resolved_at = datetime('now') WHERE id = ? AND document_id = ? AND status = 'pending'")
        .run(status, userId, id, docId).changes > 0;
    },

    removeShare: (docId: number, userId: number) =>
      db.prepare("DELETE FROM document_shares WHERE document_id = ? AND user_id = ?").run(docId, userId).changes > 0,
  };
}
export type Repo = ReturnType<typeof makeRepo>;
