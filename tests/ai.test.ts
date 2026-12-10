import { describe, it, expect } from "vitest";
import request from "supertest";
import { openDb, makeRepo } from "../server/db.ts";
import { createApp, validateSuggestions } from "../server/app.ts";
import { rateLimiter, type Ai, type ReviewItem } from "../server/ai.ts";

// A fake model: no network, no cost, and it tries an XSS payload to prove we sanitize model output.
const calls: string[] = [];
const fakeAi: Ai = {
  rewrite: async (action, html) => { calls.push(action); return `<p>${action.toUpperCase()}: ${html}<script>alert(1)</script></p>`; },
  summarize: async (title) => ({ summary: `About ${title}`, key_points: ["a"], action_items: [] }),
  review: async () => [
    { original: "covers goals", replacement: "sets out goals", reason: "Stronger verb", category: "clarity" },
    { original: "text that is not in the doc", replacement: "x", reason: "hallucinated", category: "grammar" },
  ],
};

const LONG = "<p>" + "This launch plan covers goals, owners and open questions. ".repeat(3) + "</p>";

async function setup(ai: Ai | null = fakeAi, limit = rateLimiter(30, 60_000)) {
  const app = createApp(makeRepo(openDb(":memory:")), ai, limit);
  const doc = (await request(app).post("/api/documents").set("x-user-id", "1").send({ title: "Plan", content: LONG })).body;
  await request(app).post(`/api/documents/${doc.id}/shares`).set("x-user-id", "1").send({ email: "carol@ajaia.test", role: "viewer" });
  return { app, id: doc.id as number };
}

describe("AI features", () => {
  it("reports whether AI is enabled", async () => {
    expect((await request((await setup()).app).get("/api/config")).body).toEqual({ ai: true });
    expect((await request((await setup(null)).app).get("/api/config")).body).toEqual({ ai: false });
  });

  it("rewrites a selection and sanitizes the model's output", async () => {
    const { app, id } = await setup();
    const res = await request(app).post(`/api/documents/${id}/ai/rewrite`).set("x-user-id", "1")
      .send({ action: "shorten", html: "<p>hello <img src=x onerror=alert(1)></p>" }).expect(200);
    expect(res.body.html).toContain("hello");
    expect(res.body.html).not.toMatch(/script|onerror|<img/);
    expect(calls).toContain("shorten");
  });

  it("lets viewers summarize but not rewrite", async () => {
    const { app, id } = await setup();
    await request(app).post(`/api/documents/${id}/ai/rewrite`).set("x-user-id", "3").send({ action: "improve", html: "<p>x</p>" }).expect(403);
    const res = await request(app).post(`/api/documents/${id}/ai/summary`).set("x-user-id", "3").expect(200);
    expect(res.body.summary).toBe("About Plan");
  });

  it("hides documents from strangers on AI routes too", async () => {
    const { app, id } = await setup();
    await request(app).post(`/api/documents/${id}/ai/summary`).set("x-user-id", "2").expect(404);
  });

  it("validates input and returns 503 when AI is off", async () => {
    const { app, id } = await setup();
    await request(app).post(`/api/documents/${id}/ai/rewrite`).set("x-user-id", "1").send({ action: "hack", html: "<p>x</p>" }).expect(400);
    await request(app).post(`/api/documents/${id}/ai/rewrite`).set("x-user-id", "1").send({ action: "improve", html: "  " }).expect(400);
    const off = await setup(null);
    await request(off.app).post(`/api/documents/${off.id}/ai/summary`).set("x-user-id", "1").expect(503);
  });

  it("rate-limits per user", async () => {
    const { app, id } = await setup(fakeAi, rateLimiter(1, 60_000));
    await request(app).post(`/api/documents/${id}/ai/summary`).set("x-user-id", "1").expect(200);
    await request(app).post(`/api/documents/${id}/ai/summary`).set("x-user-id", "1").expect(429);
  });
});

describe("AI review (suggestion mode)", () => {
  it("stores only suggestions that anchor to the document, visible to collaborators", async () => {
    const { app, id } = await setup();
    const res = await request(app).post(`/api/documents/${id}/ai/review`).set("x-user-id", "1").send({ focus: "general" }).expect(200);
    expect(res.body.dropped).toBe(1);
    expect(res.body.suggestions).toMatchObject([{ original: "covers goals", replacement: "sets out goals", status: "pending" }]);
    // Carol (viewer) sees the same pending suggestion when opening the doc...
    const asViewer = await request(app).get(`/api/documents/${id}`).set("x-user-id", "3").expect(200);
    expect(asViewer.body.suggestions).toHaveLength(1);
    // ...but cannot run a review or resolve one.
    await request(app).post(`/api/documents/${id}/ai/review`).set("x-user-id", "3").send({}).expect(403);
    await request(app).patch(`/api/documents/${id}/suggestions/${res.body.suggestions[0].id}`).set("x-user-id", "3").send({ status: "accepted" }).expect(403);
  });

  it("accepts a suggestion once; a second resolve conflicts", async () => {
    const { app, id } = await setup();
    const { body } = await request(app).post(`/api/documents/${id}/ai/review`).set("x-user-id", "1").send({});
    const sid = body.suggestions[0].id;
    const after = await request(app).patch(`/api/documents/${id}/suggestions/${sid}`).set("x-user-id", "1").send({ status: "accepted" }).expect(200);
    expect(after.body[0].status).toBe("accepted");
    await request(app).patch(`/api/documents/${id}/suggestions/${sid}`).set("x-user-id", "1").send({ status: "rejected" }).expect(409);
  });

  it("a re-review replaces pending suggestions but keeps resolved history", async () => {
    const { app, id } = await setup();
    const first = (await request(app).post(`/api/documents/${id}/ai/review`).set("x-user-id", "1").send({})).body.suggestions[0];
    await request(app).patch(`/api/documents/${id}/suggestions/${first.id}`).set("x-user-id", "1").send({ status: "rejected" });
    const second = await request(app).post(`/api/documents/${id}/ai/review`).set("x-user-id", "1").send({}).expect(200);
    expect(second.body.suggestions.map((s: { status: string }) => s.status)).toEqual(["rejected", "pending"]);
  });

  it("validateSuggestions drops unanchored, no-op, multi-line and overlapping edits", () => {
    const text = "The quick brown fox.\nJumps over the dog.";
    const s = (original: string, replacement = "X"): ReviewItem => ({ original, replacement, reason: "r", category: "clarity" });
    const { kept, dropped } = validateSuggestions(
      [s("quick brown"), s("brown"), s("fox.\nJumps"), s("the dog", "the dog"), s("missing"), s("over the")],
      text,
    );
    expect(kept.map((k) => k.original)).toEqual(["quick brown", "over the"]);
    expect(dropped).toBe(4);
  });
});
