# Ajaia Docs

A lightweight collaborative document editor: create and format documents, import files, share them as editor or viewer, and get **AI suggestions as tracked changes** that you accept or reject one by one.

**Live demo:** https://ajaia-docs-p7jd.onrender.com (free hosting: the first load after ~15 min idle takes 30–60 s)

## Demo accounts (no password: pick one on the sign-in screen)

| User | Email | What to look at |
|---|---|---|
| Alice Chen | alice@ajaia.test | Owns "Q1 Launch Plan" (shared with Bob as editor, Carol as viewer) and a private doc; Bob shared "Design review notes" with her as viewer |
| Bob Martinez | bob@ajaia.test | Can edit Alice's plan |
| Carol Singh | carol@ajaia.test | Can only view Alice's plan |

Use **Switch user** (top right) to move between accounts.

## Features
- **Documents:** create, rename (click the title), edit, delete (owner only). Autosaves ~1 s after you stop typing, with a visible "Saving… / Saved" state.
- **Rich text (TipTap):** bold, italic, underline, Heading 1–3, bulleted and numbered lists, undo/redo, standard keyboard shortcuts.
- **File upload:** **Upload file** turns a `.txt`, `.md` or `.docx` file (max 2 MB) into a new editable document, keeping headings, lists and bold/italic where the source has them. Other types are rejected with a clear message.
- **Sharing:** the owner shares by email with **Can edit** or **View only**, can change roles and remove access. The home page separates **My documents** and **Shared with me** (showing owner and access level). Viewers get a read-only editor.
- **Persistence:** SQLite. Content is stored as sanitized HTML, so formatting survives reloads.
- **Conflict safety:** each save carries a version number. If someone else saved first, the save is rejected (409) and the user is warned instead of either edit being silently overwritten.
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
| `npm test` | 25 tests: access control, sharing, validation, sanitizing, conflicts, file import, AI routes (fake model), suggestion validation and anchoring |
| `npm run typecheck` | TypeScript check |
| `npm run build && npm start` | Production mode: one Express server serves the API and the built app on :3001 |

## Deploy
Render free tier, one web service from `render.yaml` (New → Blueprint → select repo). Set `ANTHROPIC_API_KEY` in Render to turn on AI; reviewers never need their own key.

## Project layout
```
server/  index.ts (entry) · app.ts (routes, access control, suggestion validation) · db.ts (schema + queries)
         ai.ts (all Claude calls + rate limit) · content.ts (sanitizing, import, export) · seed.ts
src/     App.tsx (auth + routing) · DocList.tsx · EditorPage.tsx (autosave, conflicts)
         suggestions.ts (ProseMirror plugin: inline tracked changes) · ReviewPanel.tsx
         AiTools.tsx (rewrite menu, summary) · Toolbar.tsx · ShareDialog.tsx · api.ts
tests/   api.test.ts · ai.test.ts · suggestions.test.ts · fixtures/sample.docx
docs/    ARCHITECTURE.md · AI_WORKFLOW.md
```

## Known limitations
- **Mock auth:** the browser sends the chosen user's id in a header. This is for demoing sharing only and is not secure.
- **No real-time co-editing:** two people editing at once get a conflict warning rather than merged edits.
- **Demo data resets:** Render's free disk is wiped on each redeploy, so the demo data is re-seeded.
