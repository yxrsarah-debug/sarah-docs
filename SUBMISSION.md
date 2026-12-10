# Submission — Sarah Docs

**Candidate:** Xirui (Sarah) Yu
**Live product:** https://sarah-docs.onrender.com (free hosting: the first load after ~15 min idle can take 30–60 s)
**Walkthrough video:** https://youtu.be/66C169XFq0k (also in `VIDEO_URL.txt`)
**Source on GitHub:** https://github.com/yxrsarah-debug/sarah-docs

## Test accounts (no passwords)
Pick one on the sign-in screen. To test sharing, open a second browser window in private/incognito mode and sign in as another user.

| User | Email (use it in the Share dialog) | Seeded access |
|---|---|---|
| Alice Chen | alice@ajaia.test | Owns "Q1 Launch Plan", "Draft: Welcome email for new customers" and a private doc |
| Bob Martinez | bob@ajaia.test | Editor on Alice's plan and welcome email; owns "Design review notes" (shared with Alice as viewer) |
| Carol Singh | carol@ajaia.test | Viewer on Alice's plan |

## Run locally
Node.js 22.13+: `npm install`, then `npm run dev`, then open http://localhost:5173. AI features are optional and need `ANTHROPIC_API_KEY` in `.env` (see `.env.example`). Full steps in `README.md`.

## Included in this folder
| Item | Path |
|---|---|
| Source code | `server/` (API, real-time server, database), `src/` (React app), `index.html` |
| Tests (30) | `tests/` (including `tests/fixtures/sample.docx`) |
| Config | `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `.env.example`, `.gitignore` |
| Setup and run instructions | `README.md` |
| Architecture note | `docs/ARCHITECTURE.md` |
| AI workflow note | `docs/AI_WORKFLOW.md` |
| Screenshots | `docs/screenshots/` (real-time co-editing, read-only viewer, AI suggestions) |
| Walkthrough video link | `VIDEO_URL.txt` |
| Deployment config (Render) | `render.yaml` |
| This file | `SUBMISSION.md` |

No extra setup is needed to review: the live URL and seeded accounts work as-is.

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

**Incomplete or simplified on purpose**
- Mock authentication (pick a seeded user)
- One server instance holds live documents (scaling out needs Redis)
- New AI suggestion lists and title renames reach collaborators when they reopen the document (edits themselves are live)
- Demo data resets when the free host redeploys

**What I would build next with another 2–4 hours**
1. Version history: Yjs snapshots per save, preview and restore (also a safety net for "Accept all")
2. Push AI review suggestions and renames live to collaborators (via Yjs shared maps)
3. Real authentication (email magic link) and Postgres for durable hosting
