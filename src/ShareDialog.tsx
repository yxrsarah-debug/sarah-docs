import { useState, type FormEvent } from "react";
import { api, type Share, type User } from "./api.ts";

export function ShareDialog({ docId, owner, initial, onClose }: { docId: number; owner: User; initial: Share[]; onClose: () => void }) {
  const [shares, setShares] = useState(initial);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Share["role"]>("editor");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (p: Promise<Share[]>) => {
    setBusy(true); setError(null);
    try { setShares(await p); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(api.share(docId, email, role))) setEmail("");
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="card dialog" role="dialog" aria-label="Share document" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>Share</h2>
          <button className="ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <form onSubmit={add} className="row">
          <input type="email" required placeholder="Email, e.g. bob@ajaia.test" value={email} onChange={(e) => setEmail(e.target.value)} />
          <select value={role} onChange={(e) => setRole(e.target.value as Share["role"])} aria-label="Access level">
            <option value="editor">Can edit</option>
            <option value="viewer">View only</option>
          </select>
          <button disabled={busy || !email}>Share</button>
        </form>
        <p className="muted small">Demo accounts: alice@ajaia.test, bob@ajaia.test, carol@ajaia.test</p>
        {error && <div className="banner error" role="alert">{error}</div>}
        <h3>People with access</h3>
        <ul className="people">
          <li><span className="avatar">{owner.name[0]}</span><span className="grow">{owner.name}<span className="muted small">{owner.email}</span></span><span className="muted">Owner</span></li>
          {shares.map((s) => (
            <li key={s.user_id}>
              <span className="avatar">{s.name[0]}</span>
              <span className="grow">{s.name}<span className="muted small">{s.email}</span></span>
              <select value={s.role} disabled={busy} aria-label={`Access for ${s.name}`}
                onChange={(e) => run(api.share(docId, s.email, e.target.value as Share["role"]))}>
                <option value="editor">Can edit</option>
                <option value="viewer">View only</option>
              </select>
              <button className="ghost danger" disabled={busy} onClick={() => run(api.unshare(docId, s.user_id))}>Remove</button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
