import express from "express";
import path from "node:path";
import { openDb, makeRepo } from "./db.ts";
import { createApp } from "./app.ts";
import { seedDemo } from "./seed.ts";
import { makeClaudeAi, rateLimiter } from "./ai.ts";
import { createCollab } from "./collab.ts";

const repo = makeRepo(openDb());
if (process.env.SEED_DEMO !== "false") seedDemo(repo);
const ai = makeClaudeAi();
console.log(ai ? "AI features: on" : "AI features: off (set ANTHROPIC_API_KEY to enable)");
const collab = createCollab(repo);
const app = createApp(repo, ai, rateLimiter(30, 60 * 60 * 1000), collab);

// In production the same server serves the built React app (one service to deploy).
if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
const server = app.listen(port, () => console.log(`Server on http://localhost:${port} (live editing on ws ${"/collab"})`));
collab.attach(server);

// Persist any pending live edits before the process stops (e.g. on redeploy).
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => { collab.hocuspocus.flushPendingStores(); setTimeout(() => process.exit(0), 500); });
}
