import { useEffect, useRef, useState } from "react";
import { api, timeAgo, type DocSummary } from "./api.ts";
import { navigate } from "./App.tsx";

export function DocList() {
  const [data, setData] = useState<{ owned: DocSummary[]; shared: DocSummary[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"new" | "upload" | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => { api.list().then(setData).catch((e) => setError(e.message)); }, []);

  const create = async () => {
    setBusy("new"); setError(null);
    try { navigate(`#/doc/${(await api.create()).id}`); } catch (e) { setError((e as Error).message); setBusy(null); }
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy("upload"); setError(null);
    try { navigate(`#/doc/${(await api.import(file)).id}`); }
    catch (e) { setError((e as Error).message); setBusy(null); }
    finally { if (fileInput.current) fileInput.current.value = ""; }
  };

  return (
    <main className="page">
      <div className="actions">
        <button onClick={create} disabled={!!busy}>{busy === "new" ? "Creating…" : "+ New document"}</button>
        <button className="secondary" onClick={() => fileInput.current?.click()} disabled={!!busy}>
          {busy === "upload" ? "Importing…" : "Upload file"}
        </button>
        <span className="muted small">Upload turns a .txt, .md or .docx file (max 2 MB) into a new editable document.</span>
        <input ref={fileInput} type="file" accept=".txt,.md,.docx" hidden onChange={(e) => upload(e.target.files?.[0])} />
      </div>
      {error && <div className="banner error" role="alert">{error}</div>}
      {!data ? <p className="muted">Loading documents…</p> : (
        <>
          <Section title="My documents" empty="You haven't created any documents yet." docs={data.owned} />
          <Section title="Shared with me" empty="Nothing has been shared with you yet." docs={data.shared} />
        </>
      )}
    </main>
  );
}

function Section({ title, empty, docs }: { title: string; empty: string; docs: DocSummary[] }) {
  return (
    <section className="doc-section">
      <h2>{title} <span className="count">{docs.length}</span></h2>
      {docs.length === 0 ? <p className="muted">{empty}</p> : (
        <ul className="doc-list">
          {docs.map((d) => (
            <li key={d.id}>
              <a href={`#/doc/${d.id}`}>
                <span className="doc-icon" aria-hidden>📄</span>
                <span className="grow">
                  <strong>{d.title}</strong>
                  <span className="muted small">
                    {d.owner_name ? `Owner: ${d.owner_name} · ` : ""}Edited {timeAgo(d.updated_at)}
                  </span>
                </span>
                {d.role && <span className={`badge ${d.role}`}>{d.role === "editor" ? "Can edit" : "View only"}</span>}
                {!!d.share_count && <span className="badge">Shared · {d.share_count}</span>}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
