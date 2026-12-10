import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as Y from "yjs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { openDb, makeRepo, type Repo } from "../server/db.ts";
import { createApp } from "../server/app.ts";
import { createCollab, htmlToYdoc, ydocToHtml, type Collab } from "../server/collab.ts";
import { rateLimiter } from "../server/ai.ts";
import { YJS_FIELD } from "../server/schema.ts";

describe("CRDT merge and per-user undo (pure Yjs)", () => {
  it("converges after concurrent offline edits, and undo only reverts my own edit", () => {
    const a = new Y.Doc(), b = new Y.Doc();
    const ta = a.getText("t"), tb = b.getText("t");
    a.transact(() => ta.insert(0, "Hello world"), "seed");
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const undoA = new Y.UndoManager(ta, { trackedOrigins: new Set(["alice"]) });

    a.transact(() => ta.insert(5, " collaborative"), "alice"); // both edit while "offline"
    b.transact(() => tb.insert(11, "!"), "bob");
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
    expect(ta.toString()).toBe("Hello collaborative world!");
    expect(tb.toString()).toBe(ta.toString());

    undoA.undo(); // Alice's Cmd+Z
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
    expect(ta.toString()).toBe("Hello world!"); // Bob's "!" survives
    expect(tb.toString()).toBe("Hello world!");
  });

  it("round-trips rich text between HTML and the Yjs document", () => {
    const html = "<h2>Plan</h2><p><strong>Bold</strong> <em>it</em> <u>u</u></p><ul><li><p>one</p></li></ul><ol><li><p>two</p></li></ol>";
    expect(ydocToHtml(htmlToYdoc(html))).toBe(html);
  });
});

// ---- Integration: real WebSocket connections through the app's collaboration server ----
let server: Server, collab: Collab, repo: Repo, url: string;
const providers: HocuspocusProvider[] = [];

beforeAll(async () => {
  repo = makeRepo(openDb(":memory:"));
  collab = createCollab(repo, { debounce: 50 });
  const app = createApp(repo, null, rateLimiter(30, 60_000), collab);
  server = await new Promise<Server>((r) => { const s = app.listen(0, () => r(s)); });
  collab.attach(server);
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/collab`;
});
afterAll(async () => {
  providers.forEach((p) => p.destroy());
  await new Promise((r) => server.close(r));
});

function connect(userId: number, docId: number) {
  return new Promise<HocuspocusProvider>((resolve, reject) => {
    const p = new HocuspocusProvider({
      url, name: `doc-${docId}`, token: String(userId),
      onSynced: () => resolve(p),
      onAuthenticationFailed: () => reject(new Error("denied")),
    });
    providers.push(p);
  });
}
const addParagraph = (doc: Y.Doc, text: string) => {
  const p = new Y.XmlElement("paragraph");
  p.insert(0, [new Y.XmlText(text)]);
  doc.getXmlFragment(YJS_FIELD).push([p]);
};
const until = async (cond: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 20)); }
};

describe("live collaboration server", () => {
  it("syncs edits between users live and persists them to the database", async () => {
    const id = repo.createDoc(1, "Live", "<p>Start</p>");
    repo.upsertShare(id, 2, "editor");
    const alice = await connect(1, id), bob = await connect(2, id);
    expect(ydocToHtml(bob.document)).toBe("<p>Start</p>"); // seeded from stored HTML

    addParagraph(alice.document, "From Alice");
    addParagraph(bob.document, "From Bob");
    await until(() => ydocToHtml(alice.document) === ydocToHtml(bob.document) && ydocToHtml(bob.document).includes("From Alice"));

    // Debounced store writes both the CRDT state and an HTML snapshot.
    await until(() => (repo.getDoc(id)!.content.includes("From Bob") && repo.getDoc(id)!.ydoc !== null));
    expect(repo.getDoc(id)!.content).toContain("From Alice");
  });

  it("enforces viewer read-only on the server, even if the client edits anyway", async () => {
    const id = repo.createDoc(1, "RO", "<p>Original</p>");
    repo.upsertShare(id, 3, "viewer");
    const alice = await connect(1, id), carol = await connect(3, id);
    addParagraph(carol.document, "Carol hack"); // a tampered client writing locally
    addParagraph(alice.document, "Alice ok");
    await until(() => ydocToHtml(carol.document).includes("Alice ok"));
    await new Promise((r) => setTimeout(r, 200));
    expect(ydocToHtml(alice.document)).not.toContain("Carol hack");
    expect(repo.getDoc(id)!.content).not.toContain("Carol hack");
  });

  it("refuses live connections from users without access", async () => {
    const id = repo.createDoc(1, "Private", "<p>secret</p>");
    await expect(connect(2, id)).rejects.toThrow("denied");
    await expect(connect(999, id)).rejects.toThrow("denied");
  });
});
