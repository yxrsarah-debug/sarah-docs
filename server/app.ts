import express, { type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import { z } from "zod";
import type { Repo, Role, User } from "./db.ts";

/** What the REST layer needs to know about live editing (see collab.ts). */
export interface LiveDocs {
  liveHtml(docId: number): string | null;
  isOpen(docId: number): boolean;
}
import { sanitize, fileToDocument, toMarkdown, htmlToText, MAX_UPLOAD_BYTES, UnsupportedFileError } from "./content.ts";
import Anthropic from "@anthropic-ai/sdk";
import { REWRITE_ACTIONS, AiUnavailableError, rateLimiter, type Ai, type RewriteAction, type ReviewItem } from "./ai.ts";

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

declare module "express-serve-static-core" {
  interface Request { user: User }
}

const Title = z.string().trim().min(1, "Title is required").max(200);
const Content = z.string().max(1_000_000, "Document is too large");
const CreateDoc = z.object({ title: Title.default("Untitled document"), content: Content.default("") });
const UpdateDoc = z
  .object({ title: Title.optional(), content: Content.optional(), baseVersion: z.number().int().positive().optional() })
  .refine((v) => v.title !== undefined || v.content !== undefined, "Nothing to update")
  .refine((v) => v.content === undefined || v.baseVersion !== undefined, "baseVersion is required when saving content");
const ShareInput = z.object({ email: z.string().trim().email("Enter a valid email"), role: z.enum(["editor", "viewer"]) });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } });

const Rewrite = z.object({
  action: z.enum(Object.keys(REWRITE_ACTIONS) as [RewriteAction, ...RewriteAction[]]),
  html: z.string().trim().min(1, "Select some text first").max(20_000, "Selection is too long for AI (max ~20,000 characters)"),
});

const REVIEW_FOCUS = {
  general: "Overall quality: clarity, correctness and concision.",
  grammar: "Spelling, grammar and punctuation only.",
  concise: "Cut wordiness and repetition.",
  professional: "Clear, professional business tone.",
} as const;
const Review = z.object({ focus: z.enum(Object.keys(REVIEW_FOCUS) as [keyof typeof REVIEW_FOCUS, ...(keyof typeof REVIEW_FOCUS)[]]).default("general") });
const Resolve = z.object({ status: z.enum(["accepted", "rejected", "stale"]) });

/**
 * Model output is untrusted: keep only suggestions whose "original" really exists on a single line of the
 * document (so the editor can anchor it), that actually change something, and that don't overlap each other.
 */
export function validateSuggestions(items: ReviewItem[], docText: string) {
  const lines = docText.split("\n");
  const kept: ReviewItem[] = [];
  let dropped = 0;
  for (const it of items) {
    const original = it.original.trim() ? it.original : "";
    const ok =
      original.length > 0 &&
      original.length <= 600 &&
      it.replacement !== original &&
      lines.some((l) => l.includes(original)) &&
      !kept.some((k) => k.original.includes(original) || original.includes(k.original));
    if (ok) kept.push({ ...it, replacement: it.replacement.slice(0, 2000), reason: it.reason.slice(0, 300) });
    else dropped++;
  }
  return { kept, dropped };
}

export function createApp(
  repo: Repo,
  ai: Ai | null = null,
  aiLimit = rateLimiter(30, 60 * 60 * 1000),
  live: LiveDocs = { liveHtml: () => null, isOpen: () => false },
) {
  /** Current content: the live collaborative version if open, otherwise the stored snapshot. */
  const currentHtml = (docId: number, stored: string) => live.liveHtml(docId) ?? stored;

  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  // Public: the sign-in screen lists seeded accounts.
  app.get("/api/users", (_req, res) => res.json(repo.users()));
  app.get("/api/config", (_req, res) => res.json({ ai: ai !== null }));

  // Mock auth: the client sends the signed-in user's id. Real auth (sessions/OAuth) would replace
  // only this middleware; every route below already authorizes against req.user.
  app.use("/api", (req, _res, next) => {
    const user = repo.userById(Number(req.header("x-user-id")));
    if (!user) return next(new HttpError(401, "Please sign in"));
    req.user = user;
    next();
  });

  /** Load a document and enforce the minimum role. 404 (not 403) when no access, so ids don't leak. */
  const access = (req: Request, need: Role) => {
    const id = Number(req.params.id);
    const role = Number.isInteger(id) ? repo.roleFor(id, req.user.id) : null;
    if (!role) throw new HttpError(404, "Document not found");
    const rank = { viewer: 0, editor: 1, owner: 2 };
    if (rank[role] < rank[need]) throw new HttpError(403, need === "owner" ? "Only the owner can do that" : "You have view-only access");
    return { id, role, doc: repo.getDoc(id)! };
  };

  app.get("/api/me", (req, res) => res.json(req.user));

  app.get("/api/documents", (req, res) => {
    res.json({ owned: repo.listOwned(req.user.id), shared: repo.listShared(req.user.id) });
  });

  app.post("/api/documents", (req, res) => {
    const input = CreateDoc.parse(req.body ?? {});
    const id = repo.createDoc(req.user.id, input.title, sanitize(input.content));
    res.status(201).json(repo.getDoc(id));
  });

  app.post("/api/documents/import", upload.single("file"), async (req, res) => {
    if (!req.file) throw new HttpError(400, "Choose a file to upload");
    const { title, html } = await fileToDocument(req.file.originalname, req.file.buffer);
    const id = repo.createDoc(req.user.id, title, html);
    res.status(201).json(repo.getDoc(id));
  });

  app.get("/api/documents/:id", (req, res) => {
    const { doc, role } = access(req, "viewer");
    const owner = repo.userById(doc.owner_id)!;
    const { ydoc: _ydoc, ...rest } = doc; // binary CRDT state never goes over REST
    res.json({ ...rest, content: currentHtml(doc.id, doc.content), role, owner, shares: role === "owner" ? repo.shares(doc.id) : undefined, suggestions: repo.suggestions(doc.id) });
  });

  app.patch("/api/documents/:id", (req, res) => {
    const { id } = access(req, "editor");
    const input = UpdateDoc.parse(req.body);
    if (input.content === undefined) {
      repo.renameDoc(id, input.title!); // live content edits flow through the collaboration channel
    } else {
      // Whole-document writes over REST (API clients, tests). Refused while people are editing live,
      // because the in-memory CRDT would overwrite it on the next save.
      if (live.isOpen(id)) throw new HttpError(409, "This document is open for live editing. Edit it in the editor.");
      const ok = repo.updateDoc(id, input.baseVersion!, { title: input.title, content: sanitize(input.content) });
      if (!ok) throw new HttpError(409, "This document was changed by someone else. Reload to get the latest version.");
    }
    const doc = repo.getDoc(id)!;
    res.json({ id: doc.id, title: doc.title, version: doc.version, updated_at: doc.updated_at });
  });

  app.delete("/api/documents/:id", (req, res) => {
    const { id } = access(req, "owner");
    repo.deleteDoc(id);
    res.status(204).end();
  });

  app.get("/api/documents/:id/export.md", (req, res) => {
    const { doc } = access(req, "viewer");
    const filename = doc.title.replace(/[^\w\- ]+/g, "").trim() || "document";
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}.md"`);
    res.send(`# ${doc.title}\n\n${toMarkdown(currentHtml(doc.id, doc.content))}\n`);
  });

  // ---- AI (optional) ----
  const requireAi = (req: Request) => {
    if (!ai) throw new HttpError(503, "AI features are not configured on this server");
    if (!aiLimit(req.user.id)) throw new HttpError(429, "AI limit reached (30 requests/hour). Try again later.");
    return ai;
  };

  // Rewrites a selected fragment. Editors only: the result goes into the document.
  app.post("/api/documents/:id/ai/rewrite", async (req, res) => {
    access(req, "editor");
    const input = Rewrite.parse(req.body);
    const html = sanitize(await requireAi(req).rewrite(input.action, sanitize(input.html)));
    if (!html.trim()) throw new HttpError(502, "AI returned an empty result. Try again.");
    res.json({ html });
  });

  // Summarizes the saved document. Anyone who can read it can summarize it.
  app.post("/api/documents/:id/ai/summary", async (req, res) => {
    const { doc } = access(req, "viewer");
    const text = htmlToText(currentHtml(doc.id, doc.content));
    if (text.length < 40) throw new HttpError(400, "Write a bit more before summarizing");
    res.json(await requireAi(req).summarize(doc.title, text.slice(0, 200_000)));
  });

  // AI review ("suggestion mode"): proposes tracked changes that editors accept or reject.
  // Suggestions are stored per document so every collaborator sees the same pending review.
  app.post("/api/documents/:id/ai/review", async (req, res) => {
    const { doc } = access(req, "editor");
    const { focus } = Review.parse(req.body ?? {});
    const text = htmlToText(currentHtml(doc.id, doc.content));
    if (text.length < 40) throw new HttpError(400, "Write a bit more before asking for a review");
    const raw = await requireAi(req).review(doc.title, text.slice(0, 100_000), REVIEW_FOCUS[focus]);
    const { kept, dropped } = validateSuggestions(raw, text);
    repo.replacePendingSuggestions(doc.id, req.user.id, kept);
    res.json({ suggestions: repo.suggestions(doc.id), dropped, reviewedVersion: doc.version });
  });

  app.patch("/api/documents/:id/suggestions/:sid", (req, res) => {
    const { id } = access(req, "editor");
    const { status } = Resolve.parse(req.body);
    if (!repo.resolveSuggestion(id, Number(req.params.sid), status, req.user.id)) throw new HttpError(409, "This suggestion was already resolved");
    res.json(repo.suggestions(id));
  });

  app.post("/api/documents/:id/shares", (req, res) => {
    const { id, doc } = access(req, "owner");
    const input = ShareInput.parse(req.body);
    const target = repo.userByEmail(input.email);
    if (!target) throw new HttpError(404, `No user with email ${input.email}`);
    if (target.id === doc.owner_id) throw new HttpError(400, "You already own this document");
    repo.upsertShare(id, target.id, input.role);
    res.status(201).json(repo.shares(id));
  });

  app.delete("/api/documents/:id/shares/:userId", (req, res) => {
    const { id } = access(req, "owner");
    if (!repo.removeShare(id, Number(req.params.userId))) throw new HttpError(404, "Share not found");
    res.json(repo.shares(id));
  });

  app.use("/api", (_req, _res, next) => next(new HttpError(404, "Not found")));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError) return void res.status(400).json({ error: err.issues[0]?.message ?? "Invalid input" });
    if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
    if (err instanceof UnsupportedFileError) return void res.status(415).json({ error: err.message });
    if (err instanceof AiUnavailableError) return void res.status(422).json({ error: err.message });
    if (err instanceof Anthropic.RateLimitError) return void res.status(429).json({ error: "AI is busy right now. Try again in a moment." });
    if (err instanceof Anthropic.APIError) { console.error(err); return void res.status(502).json({ error: "AI request failed. Try again." }); }
    if (err instanceof multer.MulterError)
      return void res.status(413).json({ error: err.code === "LIMIT_FILE_SIZE" ? "File is larger than 2 MB" : err.message });
    console.error(err);
    res.status(500).json({ error: "Something went wrong on our side" });
  });

  return app;
}
