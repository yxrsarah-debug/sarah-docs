import { useCallback, useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { api, ApiError, downloadMarkdown, timeAgo, type Doc, type User } from "./api.ts";
import { navigate } from "./App.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { ShareDialog } from "./ShareDialog.tsx";
import { AiRewriteMenu, SummaryPanel } from "./AiTools.tsx";
import { ReviewPanel } from "./ReviewPanel.tsx";
import { AiSuggestions } from "./suggestions.ts";

type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";
const AUTOSAVE_MS = 800;

export function EditorPage({ id, me }: { id: number; me: User }) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api.get(id).then(setDoc).catch((e: ApiError) => setLoadError(e.status === 404 ? "This document doesn't exist or you don't have access to it." : e.message));
  }, [id]);

  if (loadError) return <main className="page"><div className="banner error">{loadError} <a href="#/">Back to documents</a></div></main>;
  if (!doc) return <main className="page muted">Opening document…</main>;
  return <Editor doc={doc} me={me} />;
}

function Editor({ doc, me }: { doc: Doc; me: User }) {
  const canEdit = doc.role !== "viewer";
  const [title, setTitle] = useState(doc.title);
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState(doc.updated_at);
  const [sharing, setSharing] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"review" | "summary" | null>(doc.suggestions.some((x) => x.status === "pending") ? "review" : null);
  useEffect(() => { api.config().then((c) => setAiEnabled(c.ai)); }, []);

  // Refs so the debounced save always sends the latest values and version.
  const version = useRef(doc.version);
  const pending = useRef<{ title?: string; content?: string }>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inFlight = useRef(false);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inFlight.current || !Object.keys(pending.current).length) return;
    const patch = pending.current;
    pending.current = {};
    inFlight.current = true;
    setState("saving");
    try {
      const res = await api.save(doc.id, { ...patch, baseVersion: version.current });
      version.current = res.version;
      setSavedAt(res.updated_at);
      setError(null);
      if (Object.keys(pending.current).length) { inFlight.current = false; return flush(); } // typed during save
      setState("saved");
    } catch (e) {
      const err = e as ApiError;
      pending.current = { ...patch, ...pending.current }; // keep unsaved edits
      setState(err.status === 409 ? "conflict" : "error");
      setError(err.message);
    } finally {
      inFlight.current = false;
    }
  }, [doc.id]);

  const queue = (patch: { title?: string; content?: string }) => {
    pending.current = { ...pending.current, ...patch };
    setState((s) => (s === "conflict" ? s : "dirty"));
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, AUTOSAVE_MS);
  };

  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false } }), AiSuggestions],
    content: doc.content,
    editable: canEdit,
    onUpdate: ({ editor }) => queue({ content: editor.getHTML() }),
    editorProps: { attributes: { class: "doc-body", "aria-label": "Document content" } },
  });

  // Save on leave; warn if there are unsaved edits.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (Object.keys(pending.current).length) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); void flush(); };
  }, [flush]);

  const commitTitle = () => {
    const t = title.trim();
    if (!t) { setTitle(doc.title); return; }
    if (t !== doc.title) { doc.title = t; queue({ title: t }); }
  };

  const remove = async () => {
    if (!confirm(`Delete "${doc.title}"? This can't be undone.`)) return;
    try { await api.remove(doc.id); navigate("#/"); } catch (e) { setError((e as Error).message); }
  };

  const status = {
    saved: `Saved · ${timeAgo(savedAt)}`, dirty: "Unsaved changes", saving: "Saving…",
    error: "Not saved", conflict: "Not saved: newer version",
  }[state];

  return (
    <main className="editor-page">
      <div className="doc-header">
        <a href="#/" className="ghost back" aria-label="Back to documents">←</a>
        <input
          className="title-input" value={title} disabled={!canEdit} aria-label="Document title" maxLength={200}
          onChange={(e) => setTitle(e.target.value)} onBlur={commitTitle}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        />
        <span className={`save-state ${state}`} aria-live="polite">{canEdit ? status : ""}</span>
        {doc.role !== "owner" && <span className={`badge ${doc.role}`}>{doc.role === "editor" ? "Can edit" : "View only"} · owned by {doc.owner.name}</span>}
        <button className="secondary" title="Download as Markdown (.md)" onClick={() => downloadMarkdown(doc.id, title).catch((e) => setError(e.message))}>Export</button>
        {(aiEnabled || panel === "review") && (canEdit || doc.suggestions.length > 0) && (
          <button className={panel === "review" ? "" : "secondary"} onClick={() => setPanel((p) => (p === "review" ? null : "review"))}>✨ Review</button>
        )}
        {aiEnabled && <button className={panel === "summary" ? "" : "secondary"} onClick={() => setPanel((p) => (p === "summary" ? null : "summary"))}>Summarize</button>}
        {doc.role === "owner" && <button onClick={() => setSharing(true)}>Share</button>}
        {doc.role === "owner" && <button className="ghost danger" onClick={remove}>Delete</button>}
      </div>

      {state === "conflict" && (
        <div className="banner warn" role="alert">
          {error} Your latest edits are kept on screen — copy anything you need, then{" "}
          <button className="link" onClick={() => location.reload()}>reload</button>.
        </div>
      )}
      {state === "error" && <div className="banner error" role="alert">{error}</div>}
      {!canEdit && <div className="banner info">You have view-only access to this document. Ask {doc.owner.name} for edit access.</div>}

      {aiError && <div className="banner error" role="alert">{aiError} <button className="link" onClick={() => setAiError(null)}>Dismiss</button></div>}
      {editor && canEdit && (
        <Toolbar editor={editor}>
          {aiEnabled && <AiRewriteMenu editor={editor} docId={doc.id} onError={setAiError} />}
        </Toolbar>
      )}
      <div className={panel ? "with-panel" : ""}>
        <div className="paper"><EditorContent editor={editor} /></div>
        {panel === "review" && editor && (
          <ReviewPanel editor={editor} docId={doc.id} canEdit={canEdit} initial={doc.suggestions} beforeRun={flush} onClose={() => setPanel(null)} />
        )}
        {panel === "summary" && editor && (
          <SummaryPanel
            docId={doc.id}
            canInsert={canEdit}
            beforeRun={flush}
            onInsert={(html) => editor.chain().focus().insertContentAt(0, html).run()}
            onClose={() => setPanel(null)}
          />
        )}
      </div>

      {sharing && <ShareDialog docId={doc.id} owner={me} initial={doc.shares ?? []} onClose={() => setSharing(false)} />}
    </main>
  );
}
