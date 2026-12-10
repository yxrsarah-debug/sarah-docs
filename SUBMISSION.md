# Submission — Sarah Docs

**Candidate:** Xirui (Sarah) Yu
**Live product:** https://sarah-docs.onrender.com
**Walkthrough video:** https://youtu.be/66C169XFq0k (also in `VIDEO_URL.txt`)
**Test accounts:** no passwords. On the sign-in screen pick Alice (owner), Bob (editor) or Carol (viewer). Details in README.

## Included in this folder
| Item | Path |
|---|---|
| Source code | `server/`, `src/`, `tests/`, `package.json`, config files |
| Setup and run instructions | `README.md` |
| Architecture note | `docs/ARCHITECTURE.md` |
| AI workflow note | `docs/AI_WORKFLOW.md` |
| Walkthrough video link | `VIDEO_URL.txt` |
| Deployment config | `render.yaml` |
| This file | `SUBMISSION.md` |

No screenshots are included: the live URL and seeded accounts need no extra setup.

## Status
**Depth areas:**
1. **Real-time co-editing**: Yjs CRDT over WebSockets with live cursors, presence, per-user undo and server-enforced read-only viewers. Try it with two windows (see "Quick 30-second demo" in README).
2. **AI "Suggesting" mode.** Claude proposes tracked changes inline; editors accept or reject each one; suggestions are shared with collaborators and validated against the document. See README and `docs/ARCHITECTURE.md`.

**Working end to end**
- Real-time co-editing with live cursors, presence and per-user undo
- Create, rename, edit, reopen and delete documents (changes save automatically)
- Bold, italic, underline, H1–H3 and bulleted/numbered lists, kept after reload
- Upload a `.txt`, `.md` or `.docx` file as a new document (2 MB limit, stated in the UI)
- Share by email as editor or viewer; change role or remove access; owned and shared documents listed separately
- Enforced on the server: viewers can't edit; only owners can share or delete; strangers get 404
- SQLite persistence (Yjs state + HTML snapshot, survives restarts), HTML sanitizing
- AI: review as tracked changes, rewrite selection, summary (optional, needs the server key; rate-limited)
- Markdown export
- 30 automated tests, including live WebSocket sync and permission tests

**Partial or simplified on purpose**
- Mock authentication (pick a seeded user)
- One server instance holds live documents (scaling out needs Redis)
- New AI suggestion lists and title renames reach collaborators when they reopen the document (edits themselves are live)
- Demo data resets when the free host redeploys

**Next 2–4 hours**
1. Version history: Yjs snapshots per save, preview and restore (also a safety net for "Accept all")
2. Push AI review suggestions and renames live to collaborators (via Yjs shared maps)
3. Real authentication (email magic link) and Postgres for durable hosting
