# Architecture note

## Shape
```
React + TipTap (Vite)  ──fetch /api──►  Express (TypeScript)  ──►  SQLite (node:sqlite)
                                         ├─ zod validation
                                         ├─ role check on every document route
                                         ├─ sanitize-html / mammoth / marked / turndown
                                         └─ server/ai.ts ──► Claude API (optional)
```
One Node service serves both the API and the built frontend, so there is a single thing to deploy and no CORS setup.

## Data model
- `users(id, name, email)`: seeded accounts
- `documents(id, title, content, owner_id, version, created_at, updated_at)`
- `document_shares(document_id, user_id, role ∈ {editor, viewer})`, primary key (document_id, user_id)
- `ai_suggestions(document_id, original, replacement, reason, category, status ∈ {pending, accepted, rejected, stale}, created_by, resolved_by)`

A user's role is computed in one place (`repo.roleFor`): **owner** if they own the document, otherwise their row in `document_shares`, otherwise no access. Each route asks for a minimum role (`viewer` < `editor` < `owner`). Documents you can't access return **404, not 403**, so document ids don't reveal what exists.

## What I prioritized and why
1. **A good editing experience.** This is the core of the product. I used TipTap (ProseMirror) instead of `contentEditable` + `execCommand`: it's dependable, has keyboard shortcuts and undo, and outputs clean HTML. Autosave with a visible save state replaces the "did it save?" worry.
2. **Sharing logic that is actually enforced.** Roles are checked on the server for every route and covered by tests. The UI hides controls by role, but the server is what enforces access.
3. **Data integrity.** Stored HTML is sanitized on the server against an allowlist, since a shared document is rendered in someone else's browser (XSS). Saves use optimistic concurrency (the `version` column), so a stale tab can't silently overwrite someone else's edits.
4. **File upload in the main workflow.** Importing `.txt`, `.md` or `.docx` as a new document is the most common real need. Imported content goes through the same sanitizer.

## The in-depth feature: AI "Suggesting" mode
Out of the stretch options I went deep on one, **suggestion mode powered by AI**, because it joins the two things this role is about: a usable editor and practical AI.

How it works:
1. **Request:** an editor asks for a review with a focus. The server sends the document's plain text to Claude with a JSON schema (`original`, `replacement`, `reason`, `category`), so the response shape is guaranteed.
2. **Don't trust the model:** `validateSuggestions` keeps only edits whose `original` appears exactly on one line of the document, that actually change something, and that don't overlap other edits. The number dropped is shown to the user. Without this step, made-up quotes would show up as edits that can't be applied.
3. **Persist:** suggestions are stored per document, so the review is shared by every collaborator. Re-reviewing replaces only *pending* suggestions; accepted and rejected ones stay as history (shown as "N accepted · N rejected", a simple measure of how useful the suggestions were).
4. **Anchor by text, not position:** a ProseMirror plugin (`src/suggestions.ts`) finds each suggestion's text on every render, across bold/italic runs. Stored positions would break as soon as anyone edits; text anchoring keeps working, and when the target text is changed the card becomes "outdated" instead of applying a wrong edit.
5. **Apply like a person would:** Accept is a normal editor transaction (`insertText`, which keeps the surrounding formatting), so it's undoable and goes through the usual autosave and version check.

Guardrails: editors only (viewers can read suggestions), per-user rate limit (30 AI calls/hour), the document is wrapped as data in the prompt, model output is validated and HTML is sanitized, and the server-side model fallback is enabled. AI is off when no key is set.

## Deliberate tradeoffs
| Decision | Why | What I'd change at scale |
|---|---|---|
| Mock auth (pick a seeded user, id sent in a header) | Lets reviewers test sharing in seconds; auth isn't what's being evaluated | Real sessions/OAuth. Only the auth middleware changes; every route already uses `req.user` |
| Store content as sanitized HTML | Matches TipTap's output, easy to render, export and import | Store ProseMirror JSON for structured operations and real-time collaboration |
| Versioned saves instead of live co-editing | Real-time collaboration (Yjs + WebSockets) is several hours of work on its own; conflicts are safe instead | Yjs CRDT + a y-websocket server, with presence indicators |
| SQLite on a free host's temporary disk | Zero setup and free for reviewers; demo data re-seeds itself | Postgres (Neon/Supabase) |
| Hash routing, no router library | Two screens; deep links work on any static host | React Router once there are more pages |

## Cut on purpose
Comments, human (non-AI) suggestions, version history, images and tables, real-time cursors, PDF export, folders and search, password login. Markdown export was cheap (one dependency, one route), so it's included as a small extra.

## Quality
- 25 tests (`vitest` + `supertest`, in-memory database, fake AI model so tests are free and deterministic): access control for each role, sharing edge cases, validation, XSS sanitizing (including model output), stale-save conflicts, `.txt`/`.md`/`.docx` import, AI permissions and rate limiting, suggestion validation, and text anchoring across formatting.
- Strict TypeScript across client and server; zod validation on every request body.
- UI states for loading, empty lists, errors, view-only access and conflicts.
