# Sarah Docs

A lightweight collaborative document editor: **real-time co-editing with live cursors**, rich-text formatting, file import, sharing as editor or viewer, and **AI suggestions as tracked changes** that you accept or reject one by one.

**Live demo:** https://sarah-docs.onrender.com (free hosting: the first load after ~15 min idle takes 30–60 s)

## Quick 30-second demo
1. Open the live demo and sign in as **Alice**. Open **Q1 Launch Plan**.
2. Open the same URL in a **private/incognito window** (it keeps a separate sign-in), sign in as **Bob**, and open **Q1 Launch Plan**.
3. Type in either window: the text, a named cursor and an "Alice/Bob is here" indicator appear in the other instantly. Press ⌘Z in one window: only that user's own edits are undone.
4. Sign in as **Carol** (view only): she sees live edits but can't type.
5. As Alice, open **Draft: Welcome email for new customers** and click **✨ Review** → **Review** to see AI suggestions as tracked changes.

## Screenshots
| Real-time co-editing | Read-only viewer | AI suggestions |
|---|---|---|
| ![Real-time co-editing](docs/screenshots/1-realtime-coediting.jpg) | ![Viewer](docs/screenshots/2-viewer-read-only.jpg) | ![AI suggestions](docs/screenshots/3-ai-suggestions.jpg) |

## Demo accounts (no password: pick one on the sign-in screen)

| User | Email | What to look at |
|---|---|---|
| Alice Chen | alice@ajaia.test | Owns "Q1 Launch Plan" (shared with Bob as editor, Carol as viewer) and a private doc; Bob shared "Design review notes" with her as viewer |
| Bob Martinez | bob@ajaia.test | Can edit Alice's plan |
| Carol Singh | carol@ajaia.test | Can only view Alice's plan |

Use **Switch user** (top right) to move between accounts.

## Features
- **Real-time co-editing:** several people edit the same document at once; edits merge without conflicts (Yjs CRDT over WebSockets), each person sees the others' named cursors and who is online, and ⌘Z only undoes your own edits. Edits made while briefly offline sync on reconnect.
- **Documents:** create, rename (click the title), edit, delete (owner only). Changes save automatically; the header shows "All changes saved", "Syncing…" or "Offline".
- **Rich text (TipTap):** bold, italic, underline, Heading 1–3, bulleted and numbered lists, undo/redo, standard keyboard shortcuts.
- **File upload:** **Upload file** turns a `.txt`, `.md` or `.docx` file (max 2 MB) into a new editable document, keeping headings, lists and bold/italic where the source has them. Other types are rejected with a clear message.
- **Sharing:** the owner shares by email with **Can edit** or **View only**, can change roles and remove access. The home page separates **My documents** and **Shared with me** (showing owner and access level). Viewers get a read-only editor.
- **Persistence:** SQLite. Each document stores its collaborative (Yjs) state plus a sanitized HTML snapshot, so formatting survives reloads and server restarts.
- **Export:** download any document you can open as Markdown.

### In-depth feature: AI review ("Suggesting" mode)
Click **✨ Review** in a document, pick a focus (general, grammar, concise, professional), and Claude proposes edits:
- Each suggestion shows **inline** in the document (old text struck through in red, new text in green) and as a card with a category and one-line reason.
- **Accept** applies the edit as a normal, undoable change (formatting is kept), then autosaves. **Reject** dismisses it. **Accept all / Reject all** are available.
- Suggestions are **stored on the document**, so collaborators see the same pending review. Viewers can read suggestions but only editors can resolve them.
- Suggestions are anchored by their exact text, not positions, so they survive edits elsewhere. If someone changes the suggested text, the card is marked outdated instead of applying a wrong edit.
- The model's output is treated as untrusted: suggestions that don't match the document exactly, change nothing, span lines, or overlap are discarded, and the panel shows how many were dropped.

Also included: **✨ AI** in the toolbar rewrites the selected text (improve, fix grammar, shorten, expand, professional tone), and **Summarize** gives a summary, key points and action items you can insert at the top.

AI is optional. Without `ANTHROPIC_API_KEY` the AI buttons are hidden and everything else works. AI calls are limited to 30 per user per hour to protect the demo key.

## Run locally
Requires Node.js 22.13 or newer (uses the built-in `node:sqlite`).
```bash
npm install
cp .env.example .env   # optional: add ANTHROPIC_API_KEY to enable AI features
npm run dev            # http://localhost:5173 (API on :3001, proxied)
```
Data is stored in `./data/app.db`; delete that file to reset to the demo data.

| Command | What it does |
|---|---|
| `npm run dev` | API (auto-reload) + Vite dev server |
| `npm test` | 30 tests: access control, sharing, validation, sanitizing, file import, AI routes (fake model), suggestion validation and anchoring, CRDT merge + per-user undo, and live WebSocket sync/permissions |
| `npm run typecheck` | TypeScript check |
| `npm run build && npm start` | Production mode: one Express server serves the API and the built app on :3001 |

## Deploy
Render free tier, one web service from `render.yaml` (New → Blueprint → select repo). Set `ANTHROPIC_API_KEY` in Render to turn on AI; reviewers never need their own key.

## Project layout
```
server/  index.ts (entry) · app.ts (routes, access control, suggestion validation) · db.ts (schema + queries)
         collab.ts (Hocuspocus/Yjs live editing: auth, read-only viewers, persistence) · schema.ts
         ai.ts (all Claude calls + rate limit) · content.ts (sanitizing, import, export) · seed.ts
src/     App.tsx (auth + routing) · DocList.tsx · EditorPage.tsx (live editor, cursors, presence)
         suggestions.ts (ProseMirror plugin: inline tracked changes) · ReviewPanel.tsx
         AiTools.tsx (rewrite menu, summary) · Toolbar.tsx · ShareDialog.tsx · api.ts
tests/   api.test.ts · ai.test.ts · suggestions.test.ts · realtime.test.ts · fixtures/sample.docx
docs/    ARCHITECTURE.md · AI_WORKFLOW.md
```

## Known limitations
- **Mock auth:** the browser sends the chosen user's id in a header. This is for demoing sharing only and is not secure.
- **Single server instance:** live documents are held in one process's memory. Scaling out would need the Hocuspocus Redis extension.
- **AI suggestion lists aren't pushed live:** a collaborator sees a new review's suggestions after reopening the document (the edits themselves are live).
- **Renames aren't live:** other people see a new title after reopening the document.
- **Demo data resets:** Render's free disk is wiped on each redeploy, so the demo data is re-seeded.
