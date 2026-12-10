export type Role = "owner" | "editor" | "viewer";
export type User = { id: number; name: string; email: string };
export type DocSummary = { id: number; title: string; updated_at: string; share_count?: number; role?: Role; owner_name?: string };
export type Share = { user_id: number; name: string; email: string; role: "editor" | "viewer" };
export type SuggestionStatus = "pending" | "accepted" | "rejected" | "stale";
export type Suggestion = {
  id: number; original: string; replacement: string; reason: string;
  category: "clarity" | "grammar" | "concision" | "tone"; status: SuggestionStatus; created_at: string;
};
export type ReviewFocus = "general" | "grammar" | "concise" | "professional";
export type Doc = {
  id: number; title: string; content: string; version: number; updated_at: string;
  role: Role; owner: User; shares?: Share[]; suggestions: Suggestion[];
};

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const USER_KEY = "ajaia-docs-user";
export const session = {
  get: () => Number(localStorage.getItem(USER_KEY)) || null,
  set: (id: number) => localStorage.setItem(USER_KEY, String(id)),
  clear: () => localStorage.removeItem(USER_KEY),
};

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "x-user-id": String(session.get() ?? "") };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  let res: Response;
  try { res = await fetch(url, { method, headers, body: payload }); }
  catch { throw new ApiError(0, "Can't reach the server. Check your connection."); }
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => null))?.error ?? `Request failed (${res.status})`);
  return res.status === 204 ? (undefined as T) : res.json();
}

export type RewriteAction = "improve" | "shorten" | "grammar" | "professional" | "expand";
export type Summary = { summary: string; key_points: string[]; action_items: string[] };

let configPromise: Promise<{ ai: boolean }> | null = null;

export const api = {
  config: () => (configPromise ??= req<{ ai: boolean }>("GET", "/api/config").catch(() => ({ ai: false }))),
  aiRewrite: (id: number, action: RewriteAction, html: string) =>
    req<{ html: string }>("POST", `/api/documents/${id}/ai/rewrite`, { action, html }),
  aiReview: (id: number, focus: ReviewFocus) =>
    req<{ suggestions: Suggestion[]; dropped: number }>("POST", `/api/documents/${id}/ai/review`, { focus }),
  resolveSuggestion: (id: number, sid: number, status: Exclude<SuggestionStatus, "pending">) =>
    req<Suggestion[]>("PATCH", `/api/documents/${id}/suggestions/${sid}`, { status }),
  aiSummary: (id: number) => req<Summary>("POST", `/api/documents/${id}/ai/summary`),
  users: () => req<User[]>("GET", "/api/users"),
  list: () => req<{ owned: DocSummary[]; shared: DocSummary[] }>("GET", "/api/documents"),
  create: () => req<Doc>("POST", "/api/documents", {}),
  get: (id: number) => req<Doc>("GET", `/api/documents/${id}`),
  save: (id: number, patch: { title?: string; content?: string; baseVersion: number }) =>
    req<{ version: number; updated_at: string }>("PATCH", `/api/documents/${id}`, patch),
  rename: (id: number, title: string) => req<{ id: number; title: string }>("PATCH", `/api/documents/${id}`, { title }),
  remove: (id: number) => req<void>("DELETE", `/api/documents/${id}`),
  import: (file: File) => { const f = new FormData(); f.append("file", file); return req<Doc>("POST", "/api/documents/import", f); },
  share: (id: number, email: string, role: Share["role"]) => req<Share[]>("POST", `/api/documents/${id}/shares`, { email, role }),
  unshare: (id: number, userId: number) => req<Share[]>("DELETE", `/api/documents/${id}/shares/${userId}`),
  exportUrl: (id: number) => `/api/documents/${id}/export.md`,
};

/** Download through fetch so the auth header is sent. */
export async function downloadMarkdown(id: number, title: string) {
  const res = await fetch(api.exportUrl(id), { headers: { "x-user-id": String(session.get() ?? "") } });
  if (!res.ok) throw new ApiError(res.status, "Export failed");
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: `${title || "document"}.md` });
  a.click();
  URL.revokeObjectURL(url);
}

export const timeAgo = (sqlTime: string) => {
  const s = (Date.now() - new Date(sqlTime.replace(" ", "T") + "Z").getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(sqlTime.replace(" ", "T") + "Z").toLocaleDateString();
};
