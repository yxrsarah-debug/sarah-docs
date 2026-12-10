# Submission — Ajaia Docs

**Candidate:** Xirui (Sarah) Yu
**Live product:** https://ajaia-docs-p7jd.onrender.com
**Walkthrough video:** <VIDEO_URL> (also in `VIDEO_URL.txt`)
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
**In-depth feature: AI "Suggesting" mode.** Claude proposes tracked changes inline; editors accept or reject each one; suggestions are shared with collaborators and validated against the document. See README and `docs/ARCHITECTURE.md`.

**Working end to end**
- Create, rename, edit, autosave, reopen and delete documents
- Bold, italic, underline, H1–H3 and bulleted/numbered lists, kept after reload
- Upload a `.txt`, `.md` or `.docx` file as a new document (2 MB limit, stated in the UI)
- Share by email as editor or viewer; change role or remove access; owned and shared documents listed separately
- Enforced on the server: viewers can't edit; only owners can share or delete; strangers get 404
- SQLite persistence, HTML sanitizing, version-checked saves with a conflict warning
- AI: review as tracked changes, rewrite selection, summary (optional, needs the server key; rate-limited)
- Markdown export
- 25 automated tests

**Partial or simplified on purpose**
- Mock authentication (pick a seeded user)
- No real-time co-editing: concurrent edits are detected and blocked, not merged
- Demo data resets when the free host redeploys

**Next 2–4 hours**
1. Real-time collaboration with Yjs + WebSockets, including presence avatars
2. Version history: store a snapshot on each save and let users restore one (also a safety net for "Accept all")
3. Real authentication (email magic link) and Postgres for durable hosting
4. Comments on selected text
