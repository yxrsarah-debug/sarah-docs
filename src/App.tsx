import { useEffect, useState } from "react";
import { api, session, type User } from "./api.ts";
import { SignIn } from "./SignIn.tsx";
import { DocList } from "./DocList.tsx";
import { EditorPage } from "./EditorPage.tsx";

// Tiny hash router: "#/" = list, "#/doc/12" = editor. Keeps deep links working on static hosting.
const parseRoute = () => {
  const m = /^#\/doc\/(\d+)/.exec(location.hash);
  return m ? { page: "doc" as const, id: Number(m[1]) } : { page: "list" as const };
};
export const navigate = (hash: string) => { location.hash = hash; };

export default function App() {
  const [users, setUsers] = useState<User[] | null>(null);
  const [userId, setUserId] = useState(session.get());
  const [route, setRoute] = useState(parseRoute());
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api.users().then(setUsers).catch((e) => setLoadError(e.message));
    const onHash = () => setRoute(parseRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const me = users?.find((u) => u.id === userId) ?? null;
  const signIn = (id: number) => { session.set(id); setUserId(id); navigate("#/"); };
  const signOut = () => { session.clear(); setUserId(null); };

  if (loadError) return <div className="center"><div className="banner error">{loadError}</div></div>;
  if (!users) return <div className="center muted">Loading…</div>;
  if (!me) return <SignIn users={users} onSignIn={signIn} />;

  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="#/">Ajaia Docs</a>
        <div className="me">
          <span className="avatar" title={me.email}>{me.name[0]}</span>
          <span className="hide-sm">{me.name}</span>
          <button className="ghost" onClick={signOut}>Switch user</button>
        </div>
      </header>
      {route.page === "doc" ? <EditorPage key={`${route.id}-${me.id}`} id={route.id} me={me} /> : <DocList key={me.id} />}
    </div>
  );
}
