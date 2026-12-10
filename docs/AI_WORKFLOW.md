# AI workflow note

## Tools
- **Claude Code (Claude Opus 5.5)** in the Claude desktop app: planning, writing code, running tests, and driving a browser to check the UI.
- **Claude API (`claude-opus-5-5`)** inside the product, for AI review (suggestion mode), rewriting selected text, and summaries. It's optional: the server's key pays for it, and without a key the app works fully, so reviewers never pay.

## Where AI materially sped things up
- **Scoping:** turning the brief into a short MVP and cut list (in ARCHITECTURE.md) in minutes, before any code.
- **Boilerplate across the stack:** schema, routes, typed API client and React screens came out consistent with each other on the first pass.
- **Tests:** I described the access rules as a table (owner, editor, viewer, stranger × read, edit, share, delete) and had it turned into supertest cases. AI routes are tested against a fake model that deliberately returns an XSS payload and a made-up suggestion.
- **Library details:** the TipTap v3 API (`useEditorState`, StarterKit options), multer limits, and mammoth/marked/turndown wiring.

## What I changed or rejected
- **Changed the plan:** I first left AI out of the product (not required, and reviewers mustn't pay). I then added it as an *optional* feature on my own key, and went deep on one feature (suggestion mode) instead of adding many shallow AI buttons.
- **Didn't trust model output:** the first design applied AI suggestions by searching for the quoted text. I added server-side validation because models sometimes paraphrase the "exact" quote; those suggestions are now dropped and counted instead of failing when clicked.
- **Rejected position-based anchoring:** storing character offsets for suggestions would break after any edit. I anchor by text instead and mark suggestions "outdated" when their text changes.
- **Fixed:** copying my starter folder with a broad `--exclude dist` also removed every package's `dist` folder inside `node_modules`. The test runner failed to start; I caught it and reinstalled cleanly with `npm ci`.
- **Changed a test, not the code:** the generated `.docx` test expected real list items, but the fixture (made with macOS `textutil`) writes bullets as plain "•" text. I checked mammoth's actual output and asserted on bold formatting instead, rather than "fixing" correct import code.
- **Changed a security default:** documents you can't access return 404 instead of 403, so ids don't reveal which documents exist.
- **Added what AI didn't suggest at first:** server-side HTML sanitizing (shared documents render in other people's browsers) and version-checked saves (without them, the last save silently wins).
- **UI polish found by looking at it:** a long "save blocked" message pushed the Delete button onto a second line; I shortened it.

- **Rejected an AI-generated plan for real-time editing:** it proposed rewriting onto Next.js + Vercel + Fly.io + Postgres (three services). I kept the existing stack and attached Hocuspocus to the same Express server and SQLite database: one service, no rewrite, and built on a separate branch so the working version stayed deployed until the new one passed tests.
- **Checked library APIs against the installed code**, not memory: Hocuspocus v4 changed how connections are attached (`handleConnection` + a web `Request`), and TipTap v3 renamed the collaboration cursor extension and its undo option.

## How I verified correctness, UX and reliability
- **Automated:** 30 tests plus `tsc --noEmit` on every change, including real WebSocket clients in the test run.
- **Manual walkthrough in a real browser (production build):** signed in as each seeded user and checked:
  - formatting with toolbar and shortcuts → autosave → reload, formatting kept
  - Carol (viewer): read-only editor, no Share/Delete, private docs return "no access"
  - uploading a `.md` file → a correctly formatted new document
  - sharing by email (unknown email rejected, role change, remove)
  - simulating a concurrent save from another user → conflict banner with edits kept on screen
  - **AI review against the real Claude API** on a rough draft: 7 suggestions, all anchored inline, none dropped; accept/reject persisted after reload; the review panel reopens with pending items
  - AI rewrite ("professional") and summary (run as the viewer, which is allowed) checked for sensible output
  - **Real-time:** Alice and Bob in two browser sessions. Bob's typing appeared in Alice's editor with his named cursor and a "Bob is here" indicator; Alice accepted an AI suggestion and it appeared in Bob's editor; restarting the server kept all live edits
- **Found by looking, not by tests:** the header wrapped onto two lines once the AI buttons were added, and the "7 suggestions" note didn't update as suggestions were resolved. Both fixed.
- **Rule I followed:** AI writes the first draft. I decide the scope and the security boundaries, and nothing counts as done until a test or a check in the browser shows it working.
