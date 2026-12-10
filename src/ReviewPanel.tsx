import { useEffect, useMemo, useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { api, type ReviewFocus, type Suggestion } from "./api.ts";
import { locate, suggestionKey } from "./suggestions.ts";

const FOCUS: { id: ReviewFocus; label: string }[] = [
  { id: "general", label: "General quality" },
  { id: "grammar", label: "Grammar & spelling" },
  { id: "concise", label: "Make it concise" },
  { id: "professional", label: "Professional tone" },
];

/**
 * AI "suggesting mode". Claude proposes tracked changes; they render inline (struck-through original,
 * green replacement) and are listed here to accept or reject one by one or all at once.
 * Accepting applies the edit as a normal, undoable transaction, which then autosaves.
 */
export function ReviewPanel({ editor, docId, canEdit, initial, beforeRun, onClose }: {
  editor: Editor; docId: number; canEdit: boolean; initial: Suggestion[]; beforeRun: () => Promise<void>; onClose: () => void;
}) {
  const [items, setItems] = useState(initial);
  const [focus, setFocus] = useState<ReviewFocus>("general");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);

  // Push suggestions + active highlight into the editor plugin.
  useEffect(() => {
    editor.view.dispatch(editor.state.tr.setMeta(suggestionKey, { items, activeId }).setMeta("addToHistory", false));
  }, [editor, items, activeId]);
  useEffect(() => () => { if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(suggestionKey, { items: [], activeId: null })); }, [editor]);

  // Re-anchor on every edit: pending suggestions whose text vanished are shown as outdated.
  const anchored = useEditorState({
    editor,
    selector: ({ editor: e }) => Object.fromEntries(items.filter((s) => s.status === "pending").map((s) => [s.id, !!locate(e.state, s)])),
  });

  const pending = items.filter((s) => s.status === "pending");
  const stats = useMemo(() => ({
    accepted: items.filter((s) => s.status === "accepted").length,
    rejected: items.filter((s) => s.status === "rejected").length,
  }), [items]);

  const run = async () => {
    setBusy(true); setError(null); setNote(null); setActiveId(null);
    try {
      await beforeRun(); // review the latest saved text
      const res = await api.aiReview(docId, focus);
      setItems(res.suggestions);
      const n = res.suggestions.filter((s) => s.status === "pending").length;
      setNote(n === 0 ? "No changes suggested. The document reads well." :
        res.dropped ? `${res.dropped} suggestion${res.dropped > 1 ? "s" : ""} discarded (didn't match the text exactly)` : null);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const resolve = async (s: Suggestion, status: "accepted" | "rejected" | "stale") => {
    setError(null);
    if (status === "accepted") {
      const r = locate(editor.state, s);
      if (!r) return resolve(s, "stale");
      // insertText keeps the formatting (bold etc.) of the replaced text.
      editor.view.dispatch(editor.state.tr.insertText(s.replacement, r.from, r.to));
    }
    setItems((xs) => xs.map((x) => (x.id === s.id ? { ...x, status } : x))); // optimistic
    try { setItems(await api.resolveSuggestion(docId, s.id, status)); }
    catch (e) { setError((e as Error).message); }
  };

  const resolveAll = async (status: "accepted" | "rejected") => {
    for (const s of pending) await resolve(s, anchored[s.id] ? status : "stale");
  };

  const focusOn = (s: Suggestion) => {
    setActiveId(s.id);
    const r = locate(editor.state, s);
    if (r) {
      editor.commands.setTextSelection(r.from);
      editor.view.domAtPos(r.from).node.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  };

  return (
    <aside className="side-panel" aria-label="AI review">
      <div className="dialog-head"><h2>✨ AI review</h2><button className="ghost" onClick={onClose} aria-label="Close">✕</button></div>
      {canEdit ? (
        <>
          <p className="muted small">Claude suggests edits as tracked changes. Nothing changes until you accept.</p>
          <div className="row">
            <select value={focus} onChange={(e) => setFocus(e.target.value as ReviewFocus)} aria-label="Review focus" disabled={busy}>
              {FOCUS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
            <button onClick={run} disabled={busy}>{busy ? "Reviewing…" : pending.length ? "Re-review" : "Review"}</button>
          </div>
        </>
      ) : <p className="muted small">Suggestions from collaborators. Only editors can accept or reject them.</p>}

      {error && <div className="banner error" role="alert">{error}</div>}
      {pending.length > 0 && <div className="muted small">{pending.length} pending suggestion{pending.length > 1 ? "s" : ""}</div>}
      {note && <div className="muted small">{note}</div>}

      {pending.length > 1 && canEdit && (
        <div className="row">
          <button className="secondary" onClick={() => resolveAll("accepted")}>Accept all</button>
          <button className="ghost" onClick={() => resolveAll("rejected")}>Reject all</button>
        </div>
      )}

      <ul className="sugg-list">
        {pending.map((s) => {
          const ok = anchored[s.id] !== false;
          return (
            <li key={s.id} className={`sugg-card ${s.id === activeId ? "active" : ""} ${ok ? "" : "outdated"}`} onClick={() => focusOn(s)}>
              <span className={`cat ${s.category}`}>{s.category}</span>
              <div className="diff"><del>{s.original}</del> <ins>{s.replacement}</ins></div>
              <p className="reason">{s.reason}</p>
              {!ok && <p className="muted small">The text changed since this was suggested.</p>}
              {canEdit && (
                <div className="row" onClick={(e) => e.stopPropagation()}>
                  {ok ? <button onClick={() => resolve(s, "accepted")}>Accept</button>
                      : <button className="secondary" onClick={() => resolve(s, "stale")}>Dismiss</button>}
                  {ok && <button className="ghost" onClick={() => resolve(s, "rejected")}>Reject</button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {pending.length === 0 && !busy && !note && <p className="muted">No pending suggestions.</p>}
      {(stats.accepted + stats.rejected > 0) && (
        <p className="muted small stats">Review history: {stats.accepted} accepted · {stats.rejected} rejected</p>
      )}
    </aside>
  );
}
