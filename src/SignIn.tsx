import type { User } from "./api.ts";

export function SignIn({ users, onSignIn }: { users: User[]; onSignIn: (id: number) => void }) {
  return (
    <div className="center">
      <div className="card signin">
        <h1>Sarah Docs</h1>
        <p className="muted">Demo sign-in: pick a seeded account. Switch accounts to test sharing.</p>
        <div className="stack">
          {users.map((u) => (
            <button key={u.id} className="user-row" onClick={() => onSignIn(u.id)}>
              <span className="avatar">{u.name[0]}</span>
              <span className="grow">
                <strong>{u.name}</strong>
                <span className="muted small">{u.email}</span>
              </span>
              <span aria-hidden>→</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
