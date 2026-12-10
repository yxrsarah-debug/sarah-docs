import express from "express";
import path from "node:path";
import { openDb, makeRepo } from "./db.ts";
import { createApp } from "./app.ts";
import { seedDemo } from "./seed.ts";
import { makeClaudeAi } from "./ai.ts";

const repo = makeRepo(openDb());
if (process.env.SEED_DEMO !== "false") seedDemo(repo);
const ai = makeClaudeAi();
console.log(ai ? "AI features: on" : "AI features: off (set ANTHROPIC_API_KEY to enable)");
const app = createApp(repo, ai);

// In production the same server serves the built React app (one service to deploy).
if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`Server on http://localhost:${port}`));
