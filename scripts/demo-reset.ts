// npm run demo:reset (S8; owner, 7 Nov 2026): start the demo from a known state.
//   1. refuse if a QuakeShield server answers on this machine (it holds the database open; stop it first);
//   2. move the current demo database aside (kept, never deleted; src/lib/demo-reset.ts);
//   3. create a fresh database with the demo users (npm run users) and seed Old Dhaka and Feni (F1) with --assess, through the real
//      route handlers in this process, so the AI's link suggestions are there and nothing is linked automatically.
// Reads DB_PATH, AI_PROVIDER and the SEED_* passwords from .env.local. Then start the server as usual.
// The running-server check asks localhost on PORT (default 3000); a server on another port must be stopped by hand.
// The AI link suggestions for the seeded building come from the local mock (AI_PROVIDER=mock); another provider may
// suggest differently.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setAfterRunnerForTests } from "@/lib/after-response";
import { closeDb, getDb } from "@/lib/db";
import { moveAside } from "@/lib/demo-reset";
import { seedUsers } from "@/lib/seed-users";
import { POST as postReport } from "@/app/api/report/route";
import { POST as postSubmit } from "@/app/api/submit/route";
import { buildSeed, runSeed } from "./seed-demo.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
type Env = Record<string, string | undefined>;

async function serverAnswers(env: Env): Promise<boolean> {
  try {
    await fetch(`http://localhost:${env.PORT ?? 3000}/api/ready`, { signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    return false;
  }
}

export async function resetDemo(o: { env: Env; now?: Date; serverRunning?: (env: Env) => Promise<boolean> }): Promise<{ keptAs: string | null; posted: number; failed: number }> {
  const dbPath = o.env.DB_PATH;
  if (!dbPath || dbPath === ":memory:") throw new Error("DB_PATH must name the demo database file (see .env.local)");
  if (await (o.serverRunning ?? serverAnswers)(o.env)) throw new Error("a QuakeShield server is running; stop the server first, then run demo:reset again");
  closeDb();
  process.env.DB_PATH = dbPath; // getDb() opens the database this function moves and recreates
  const keptAs = moveAside(dbPath, o.now ?? new Date());
  seedUsers(getDb(), o.env);

  // The assessment runs after each response; here it runs right after, in order, as the server would.
  let tasks: (() => Promise<unknown>)[] = [];
  const restore = setAfterRunnerForTests((task) => { tasks.push(task); });
  // F1: two areas are 24 reports in well under a minute, above the default 20 assessments a minute. For this run only,
  // and only when AI_MAX_PER_MINUTE is not set, allow 30; the server keeps its own setting.
  const cap = process.env.AI_MAX_PER_MINUTE;
  if (cap === undefined) process.env.AI_MAX_PER_MINUTE = "30";
  try {
    const handlers = async (url: string, init: RequestInit = {}) => {
      const request = new Request(url, { ...init, headers: new Headers(init.headers) });
      const res = new URL(url).pathname === "/api/submit" ? await postSubmit(request) : await postReport(request);
      while (tasks.length) { const now = tasks; tasks = []; for (const task of now) await task(); }
      return res;
    };
    let posted = 0, failed = 0;
    for (const id of ["old-dhaka", "feni"]) {
      const graph = JSON.parse(fs.readFileSync(path.join(root, `public/map/areas/${id}/graph.json`), "utf8"));
      const area = JSON.parse(fs.readFileSync(path.join(root, `data/areas/${id}.json`), "utf8"));
      const seed = buildSeed({ graph, area, seed: 1, now: o.now ?? new Date() });
      const out = await runSeed({ fetch: handlers, gateway: "http://demo-reset.local", seed, assess: true });
      posted += out.posted;
      failed += out.failed;
    }
    return { keptAs, posted, failed };
  } finally {
    restore();
    if (cap === undefined) delete process.env.AI_MAX_PER_MINUTE;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  resetDemo({ env: process.env })
    .then((r) => {
      console.log(r.keptAs ? `demo:reset: the previous database is kept at ${r.keptAs}` : "demo:reset: there was no previous database");
      console.log(`demo:reset: fresh database with the demo users; Old Dhaka and Feni seeded: ${r.posted} reports, ${r.failed} failed`);
      closeDb();
      if (r.failed) process.exitCode = 1;
    })
    .catch((e: unknown) => {
      console.error(`demo:reset: ${e instanceof Error ? e.message : String(e)}`);
      process.exitCode = 1;
    });
}
