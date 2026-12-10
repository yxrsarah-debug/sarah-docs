import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import fs from "node:fs";
import type { Express } from "express";
import { openDb, makeRepo } from "../server/db.ts";
import { createApp } from "../server/app.ts";

// Seeded users: 1 = Alice, 2 = Bob, 3 = Carol
let app: Express;
const as = (userId: number) => ({
  get: (url: string) => request(app).get(url).set("x-user-id", String(userId)),
  post: (url: string) => request(app).post(url).set("x-user-id", String(userId)),
  patch: (url: string) => request(app).patch(url).set("x-user-id", String(userId)),
  del: (url: string) => request(app).delete(url).set("x-user-id", String(userId)),
});
const alice = () => as(1), bob = () => as(2), carol = () => as(3);

beforeEach(() => { app = createApp(makeRepo(openDb(":memory:"))); });

async function createDoc() {
  const res = await alice().post("/api/documents").send({ title: "Plan", content: "<p>Hi</p>" }).expect(201);
  return res.body as { id: number; version: number };
}

describe("documents", () => {
  it("requires sign-in", async () => {
    await request(app).get("/api/documents").expect(401);
  });

  it("creates, renames, edits and reopens a document with formatting preserved", async () => {
    const doc = await createDoc();
    const html = "<h2>Title</h2><p><strong>b</strong> <em>i</em> <u>u</u></p><ul><li>x</li></ul><ol><li>y</li></ol>";
    const saved = await alice().patch(`/api/documents/${doc.id}`).send({ title: "Renamed", content: html, baseVersion: doc.version }).expect(200);
    expect(saved.body.version).toBe(doc.version + 1);
    const reopened = await alice().get(`/api/documents/${doc.id}`).expect(200);
    expect(reopened.body).toMatchObject({ title: "Renamed", content: html, role: "owner" });
  });

  it("strips scripts and unsupported markup from saved HTML (XSS)", async () => {
    const doc = await createDoc();
    await alice().patch(`/api/documents/${doc.id}`)
      .send({ content: '<p onclick="x()">ok<script>alert(1)</script><img src=x onerror=alert(1)></p>', baseVersion: doc.version }).expect(200);
    const { body } = await alice().get(`/api/documents/${doc.id}`);
    expect(body.content).toBe("<p>ok</p>");
  });

  it("rejects a stale save instead of silently overwriting (409)", async () => {
    const doc = await createDoc();
    await alice().patch(`/api/documents/${doc.id}`).send({ content: "<p>first</p>", baseVersion: doc.version }).expect(200);
    const res = await alice().patch(`/api/documents/${doc.id}`).send({ content: "<p>stale</p>", baseVersion: doc.version }).expect(409);
    expect(res.body.error).toMatch(/changed by someone else/);
  });

  it("validates input", async () => {
    await alice().post("/api/documents").send({ title: "   " }).expect(400);
    const doc = await createDoc();
    await alice().patch(`/api/documents/${doc.id}`).send({ baseVersion: doc.version }).expect(400);
  });
});

describe("sharing and access control", () => {
  it("keeps documents private until shared", async () => {
    const doc = await createDoc();
    await bob().get(`/api/documents/${doc.id}`).expect(404);
    expect((await bob().get("/api/documents")).body).toEqual({ owned: [], shared: [] });
  });

  it("editor can edit, viewer can only read, neither can share or delete", async () => {
    const doc = await createDoc();
    await alice().post(`/api/documents/${doc.id}/shares`).send({ email: "bob@ajaia.test", role: "editor" }).expect(201);
    await alice().post(`/api/documents/${doc.id}/shares`).send({ email: "CAROL@ajaia.test", role: "viewer" }).expect(201);

    const bobList = await bob().get("/api/documents").expect(200);
    expect(bobList.body.shared).toMatchObject([{ id: doc.id, role: "editor", owner_name: "Alice Chen" }]);
    expect(bobList.body.owned).toEqual([]);

    await bob().patch(`/api/documents/${doc.id}`).send({ content: "<p>bob</p>", baseVersion: doc.version }).expect(200);
    await carol().get(`/api/documents/${doc.id}`).expect(200);
    await carol().patch(`/api/documents/${doc.id}`).send({ content: "<p>carol</p>", baseVersion: doc.version + 1 }).expect(403);
    await bob().post(`/api/documents/${doc.id}/shares`).send({ email: "carol@ajaia.test", role: "editor" }).expect(403);
    await bob().del(`/api/documents/${doc.id}`).expect(403);
  });

  it("owner can change a role and revoke access", async () => {
    const doc = await createDoc();
    await alice().post(`/api/documents/${doc.id}/shares`).send({ email: "bob@ajaia.test", role: "viewer" }).expect(201);
    const updated = await alice().post(`/api/documents/${doc.id}/shares`).send({ email: "bob@ajaia.test", role: "editor" }).expect(201);
    expect(updated.body).toMatchObject([{ email: "bob@ajaia.test", role: "editor" }]);
    await alice().del(`/api/documents/${doc.id}/shares/2`).expect(200);
    await bob().get(`/api/documents/${doc.id}`).expect(404);
  });

  it("rejects sharing with unknown users or yourself", async () => {
    const doc = await createDoc();
    await alice().post(`/api/documents/${doc.id}/shares`).send({ email: "nobody@ajaia.test", role: "viewer" }).expect(404);
    await alice().post(`/api/documents/${doc.id}/shares`).send({ email: "alice@ajaia.test", role: "viewer" }).expect(400);
    await alice().post(`/api/documents/${doc.id}/shares`).send({ email: "not-an-email", role: "viewer" }).expect(400);
  });
});

describe("file import", () => {
  it("turns a .md file into a formatted document", async () => {
    const res = await alice().post("/api/documents/import")
      .attach("file", Buffer.from("# Notes\n\n- **one**\n- two\n"), "meeting.md").expect(201);
    expect(res.body.title).toBe("meeting");
    expect(res.body.content).toContain("<h1>Notes</h1>");
    expect(res.body.content).toContain("<strong>one</strong>");
  });

  it("turns a .txt file into paragraphs and escapes HTML", async () => {
    const res = await alice().post("/api/documents/import")
      .attach("file", Buffer.from("Line <b>1</b>\n\nSecond para"), "plain.txt").expect(201);
    expect(res.body.content).toBe("<p>Line &lt;b&gt;1&lt;/b&gt;</p><p>Second para</p>");
  });

  it("turns a .docx file into a formatted document", async () => {
    const res = await alice().post("/api/documents/import")
      .attach("file", fs.readFileSync("tests/fixtures/sample.docx"), "sample.docx").expect(201);
    expect(res.body.content).toContain("Meeting notes");
    expect(res.body.content).toContain("<strong>bold</strong>");
  });

  it("rejects unsupported types and missing files", async () => {
    const res = await alice().post("/api/documents/import").attach("file", Buffer.from("x"), "photo.png").expect(415);
    expect(res.body.error).toMatch(/\.txt, \.md, \.docx/);
    await alice().post("/api/documents/import").expect(400);
  });
});
