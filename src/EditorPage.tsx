import { useEffect, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { api, ApiError, downloadMarkdown, type Doc, type User } from "./api.ts";
import { navigate } from "./App.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { ShareDialog } from "./ShareDialog.tsx";
import { AiRewriteMenu, SummaryPanel } from "./AiTools.tsx";
import { ReviewPanel } from "./ReviewPanel.tsx";
import { AiSuggestions } from "./suggestions.ts";
import { editorExtensions, YJS_FIELD } from "../server/schema.ts";

const COLORS = ["#1a73e8", "#d93025", "#188038", "#e37400", "#9334e6", "#00838f"];
export const userColor = (id: number) => COLORS[(id - 1) % COLORS.length];
const collabUrl = () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/collab`;

type Peer = { clientId: number; name: string; color: string; id: number };
type Conn = "connecting" | "connected" | "disconnected" | "denied";

export function EditorPage({ id, me }: { id: number; me: User }) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);

  useEffect(() => {
    api.get(id).then(setDoc).catch((e: ApiError) =>
      setLoadError(e.status === 404 ? "This document doesn't exist or you don't have access to it." : e.message));
  }, [id]);

  // One live connection per open document. Created in an effect so React StrictMode's
  // mount/unmount/mount cycle cleanly destroys the first one.
  useEffect(() => {
    if (!doc) return;
    const p = new HocuspocusProvider({ url: collabUrl(), name: `doc-${doc.id}`, token: String(me.id) });
    setProvider(p);
    return () => { p.destroy(); setProvider(null); };
  }, [doc?.id, me.id]);

  if (loadError) return <main className="page"><div className="banner error">{loadError} <a href="#/">Back to documents</a></div></main>;
  if (!doc || !provider) return <main className="page muted">Opening document…</main>;
  return <Editor key={provider.document.guid} doc={doc} me={me} provider={provider} />;
}

function Editor({ doc, me, provider }: { doc: Doc; me: User; provider: HocuspocusProvider }) {
  const canEdit = doc.role !== "viewer";
  const [title, setTitle] = useState(doc.title);
  const [conn, setConn] = useState<Conn>("connecting");
  const [synced, setSynced] = useState(provider.isSynced);
  const [unsynced, setUnsynced] = useState(0);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"review" | "summary" | null>(doc.suggestions.some((x) => x.status === "pending") ? "review" : null);
  useEffect(() => { api.config().then((c) => setAiEnabled(c.ai)); }, []);

  useEffect(() => {
    const onStatus = ({ status }: { status: string }) => setConn((c) => (c === "denied" ? c : (status as Conn)));
    const onSynced = ({ state }: { state: boolean }) => setSynced(state);
    const onUnsynced = ({ number }: { number: number }) => setUnsynced(number);
    const onDenied = () => setConn("denied");
    const onAwareness = () => {
      const list: Peer[] = [];
      provider.awareness?.getStates().forEach((s, clientId) => {
        if (clientId !== provider.awareness?.clientID && s.user) list.push({ clientId, ...s.user });
      });
      setPeers(list);
    };
    provider.on("status", onStatus);
    provider.on("synced", onSynced);
    provider.on("unsyncedChanges", onUnsynced);
    provider.on("authenticationFailed", onDenied);
    provider.awareness?.on("change", onAwareness);
    return () => {
      provider.off("status", onStatus);
      provider.off("synced", onSynced);
      provider.off("unsyncedChanges", onUnsynced);
      provider.off("authenticationFailed", onDenied);
      provider.awareness?.off("change", onAwareness);
    };
  }, [provider]);

  const editor = useEditor({
    extensions: [
      ...editorExtensions, // StarterKit with its own undo turned off: Yjs undo below is per-user
      Collaboration.configure({ document: provider.document, field: YJS_FIELD }),
      CollaborationCaret.configure({ provider, user: { id: me.id, name: me.name, color: userColor(me.id) } }),
      AiSuggestions,
    ],
    editable: canEdit,
    editorProps: { attributes: { class: "doc-body", "aria-label": "Document content" } },
  }, [provider]);

  const commitTitle = async () => {
    const t = title.trim();
    if (!t) { setTitle(doc.title); return; }
    if (t === doc.title) return;
    try { await api.rename(doc.id, t); doc.title = t; setError(null); }
    catch (e) { setError((e as Error).message); setTitle(doc.title); }
  };

  const remove = async () => {
    if (!confirm(`Delete "${doc.title}"? This can't be undone.`)) return;
    try { await api.remove(doc.id); navigate("#/"); } catch (e) { setError((e as Error).message); }
  };

  const status =
    conn === "denied" ? { text: "Access denied", cls: "error" } :
    conn !== "connected" ? { text: synced ? "Offline · changes sync when you reconnect" : "Connecting…", cls: "error" } :
    unsynced > 0 ? { text: "Syncing…", cls: "" } :
    { text: "All changes saved", cls: "" };

  return (
    <main className="editor-page">
      <div className="doc-header">
        <a href="#/" className="ghost back" aria-label="Back to documents">←</a>
        <input
          className="title-input" value={title} disabled={!canEdit} aria-label="Document title" maxLength={200}
          onChange={(e) => setTitle(e.target.value)} onBlur={commitTitle}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        />
        <span className={`save-state ${status.cls}`} aria-live="polite">
          <span className={`dot ${conn === "connected" ? "live" : ""}`} /> {status.text}
        </span>
        <Presence me={me} peers={peers} />
        {doc.role !== "owner" && <span className={`badge ${doc.role}`}>{doc.role === "editor" ? "Can edit" : "View only"} · owned by {doc.owner.name}</span>}
        <button className="secondary" title="Download as Markdown (.md)" onClick={() => downloadMarkdown(doc.id, title).catch((e) => setError(e.message))}>Export</button>
        {(aiEnabled || panel === "review") && (canEdit || doc.suggestions.length > 0) && (
          <button className={panel === "review" ? "" : "secondary"} onClick={() => setPanel((p) => (p === "review" ? null : "review"))}>✨ Review</button>
        )}
        {aiEnabled && <button className={panel === "summary" ? "" : "secondary"} onClick={() => setPanel((p) => (p === "summary" ? null : "summary"))}>Summarize</button>}
        {doc.role === "owner" && <button onClick={() => setSharing(true)}>Share</button>}
        {doc.role === "owner" && <button className="ghost danger" onClick={remove}>Delete</button>}
      </div>

      {error && <div className="banner error" role="alert">{error}</div>}
      {conn === "denied" && <div className="banner error" role="alert">You no longer have access to this document. <a href="#/">Back to documents</a></div>}
      {!canEdit && <div className="banner info">You have view-only access to this document. You'll see others' edits live. Ask {doc.owner.name} for edit access.</div>}
      {aiError && <div className="banner error" role="alert">{aiError} <button className="link" onClick={() => setAiError(null)}>Dismiss</button></div>}

      {editor && canEdit && (
        <Toolbar editor={editor}>
          {aiEnabled && <AiRewriteMenu editor={editor} docId={doc.id} onError={setAiError} />}
        </Toolbar>
      )}
      <div className={panel ? "with-panel" : ""}>
        <div className="paper">
          {!synced && <p className="muted">Loading the latest version…</p>}
          <EditorContent editor={editor} />
        </div>
        {panel === "review" && editor && (
          <ReviewPanel editor={editor} docId={doc.id} canEdit={canEdit} initial={doc.suggestions} beforeRun={async () => {}} onClose={() => setPanel(null)} />
        )}
        {panel === "summary" && editor && (
          <SummaryPanel
            docId={doc.id}
            canInsert={canEdit}
            beforeRun={async () => {}}
            onInsert={(html) => editor.chain().focus().insertContentAt(0, html).run()}
            onClose={() => setPanel(null)}
          />
        )}
      </div>

      {sharing && <ShareDialog docId={doc.id} owner={me} initial={doc.shares ?? []} onClose={() => setSharing(false)} />}
    </main>
  );
}

/** Who else has this document open right now (from Yjs awareness). */
function Presence({ me, peers }: { me: User; peers: Peer[] }) {
  // The same person in two tabs shows once.
  const unique = [...new Map(peers.filter((p) => p.id !== me.id).map((p) => [p.id, p])).values()];
  if (!unique.length) return null;
  return (
    <span className="presence" title={`${unique.map((p) => p.name).join(", ")} ${unique.length > 1 ? "are" : "is"} here`}>
      {unique.slice(0, 4).map((p) => (
        <span key={p.id} className="avatar sm" style={{ background: p.color }}>{p.name[0]}</span>
      ))}
      <span className="muted small inline">{unique.length === 1 ? `${unique[0].name.split(" ")[0]} is here` : `${unique.length} others here`}</span>
    </span>
  );
}
