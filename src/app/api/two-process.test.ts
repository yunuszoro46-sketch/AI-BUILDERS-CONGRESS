import Database from "better-sqlite3";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { EDGE_A } from "@/lib/__fixtures__/edges";
import { signedIn } from "./__helpers__/session";
import { GET as getReady } from "./ready/route";
import { POST as postReport } from "./report/route";

// Two real OS processes, each running the gateway's route handlers against ONE SQLite file. The in-process
// tests in concurrency.test.ts cannot show that cross-process locking works; these can.
//
// What this proves: the database file stays consistent (integrity_check ok, every report has exactly one
// receipt event, no event without a report), duplicate POSTs across processes make one row and one receipt,
// a process killed without warning leaves no half-written report, and a held write lock is waited out
// (busy_timeout 5000) or answered 503 without losing the report.
// What it does not prove: behaviour on a different filesystem, network storage, power loss, or more than
// two processes. Production runs one `next start` process; this documents that two would still be safe on a
// local disk. Every wait here is bounded (barrier file, per-test timeout), so a hang fails the test.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const FIX = path.join(ROOT, "src/lib/__fixtures__");
const REGISTER = pathToFileURL(path.join(FIX, "ts-register.mjs")).href;
const WORKER = path.join(FIX, "proc-worker.mjs");

const base = {
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668,
  accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0",
};
const ID = (n: number) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f72${String(n).padStart(4, "0")}`;
const sos = (n: number, extra: object = {}) => ({ ...base, id: ID(n), kind: "sos", ...extra });
const hazard = (n: number) => ({ ...base, id: ID(n), kind: "hazard", hazard_type: "blocked", edge_id: EDGE_A });
const postOp = (body: object, label?: string) => ({ op: "post", body, label });

type Line = { event: string; i?: number; label?: string | null; id?: string; status?: number; text?: string; ms?: number };
type Worker = { proc: ChildProcess; lines: Line[]; ready: Promise<void>; exited: Promise<number | null>; stderr: () => string };

let dir: string;
let dbFile: string;
let goFile: string;
// S3: the verify route needs a coordinator session (the PIN is retired). The parent creates the user and the session in
// the shared file before spawning; the children send its cookie and an allowed Origin.
let auth: { cookie: string; origin: string };
const live: ChildProcess[] = [];

function startWorker(name: string, ops: object[]): Worker {
  const specFile = path.join(dir, `${name}.json`);
  fs.writeFileSync(specFile, JSON.stringify({ go: goFile, ops, auth }));
  const proc = spawn(process.execPath, ["--experimental-transform-types", "--import", REGISTER, WORKER], {
    cwd: ROOT,
    env: { ...process.env, DB_PATH: dbFile, QS_SPEC: specFile, NODE_NO_WARNINGS: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  live.push(proc);
  const lines: Line[] = [];
  let err = "";
  let buf = "";
  let markReady!: () => void;
  const ready = new Promise<void>((r) => (markReady = r));
  proc.stdout!.on("data", (d: Buffer) => {
    buf += d.toString();
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const raw = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (!raw.startsWith('{"event"')) continue; // the gateway prints its own startup line on stdout
      const line = JSON.parse(raw) as Line;
      lines.push(line);
      if (line.event === "ready") markReady();
    }
  });
  proc.stderr!.on("data", (d: Buffer) => (err += d.toString()));
  const exited = new Promise<number | null>((r) => proc.on("exit", (code) => r(code)));
  return { proc, lines, ready, exited, stderr: () => err };
}

const ops = (w: Worker) => w.lines.filter((l) => l.event === "op");
const go = () => fs.writeFileSync(goFile, "go");
async function runTogether(workers: Worker[]): Promise<void> {
  await Promise.all(workers.map((w) => w.ready));
  go();
  const codes = await Promise.all(workers.map((w) => w.exited));
  workers.forEach((w, i) => expect(codes[i], `worker ${i} stderr: ${w.stderr()}`).toBe(0));
}

// Inspect the file with a fresh connection once no worker holds it.
function inspect<T>(fn: (db: Database.Database) => T): T {
  const db = new Database(dbFile);
  db.pragma("busy_timeout = 5000");
  try {
    return fn(db);
  } finally {
    db.close();
  }
}
const q = (sql: string, ...a: unknown[]) => inspect((db) => (db.prepare(sql).get(...a) as { c: number }).c);
function expectConsistent() {
  expect(inspect((db) => db.pragma("integrity_check", { simple: true }))).toBe("ok");
  expect(inspect((db) => db.pragma("foreign_key_check"))).toEqual([]);
  expect(q("select count(*) c from reports r where not exists (select 1 from report_events e where e.report_id = r.id)")).toBe(0);
  expect(q("select count(*) c from report_events e where not exists (select 1 from reports r where r.id = e.report_id)")).toBe(0);
  expect(q("select count(*) c from (select report_id from report_events where event = 'gateway_receipt' group by report_id having count(*) > 1)")).toBe(0);
  // Schema 6: the review timeline is written in the same transaction as the report, so a kill leaves every report with
  // exactly one submitted event and no event without a report.
  // schema 7: every report has exactly one "received" event, exactly one link, and its incident exists; no orphan events.
  expect(q("select count(*) c from reports r where (select count(*) from events e where e.report_id = r.id and e.type = 'report_received') != 1")).toBe(0);
  expect(q("select count(*) c from reports r where (select count(*) from report_links l join incidents i on i.id = l.incident_id where l.report_id = r.id) != 1")).toBe(0);
  expect(q("select count(*) c from events e where e.report_id is not null and not exists (select 1 from reports r where r.id = e.report_id)")).toBe(0);
  expect(q("select count(*) c from events e where e.incident_id is not null and not exists (select 1 from incidents i where i.id = e.incident_id)")).toBe(0);
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-twoproc-"));
  dbFile = path.join(dir, "gateway.db");
  goFile = path.join(dir, "go");
  vi.stubEnv("DB_PATH", dbFile);
  closeDb();
  getDb(); // create the schema once, so the workers race on data, not on creating the file
  auth = signedIn(); // a coordinator and a session in the shared file
  closeDb();
});
afterEach(() => {
  for (const p of live.splice(0)) if (p.exitCode === null) p.kill("SIGKILL");
  closeDb();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("two processes, one database file", () => {
  it("identical POSTs from both processes: one row, one event, one receipt", { timeout: 40_000 }, async () => {
    const same = Array.from({ length: 15 }, () => postOp(sos(1)));
    const a = startWorker("a", same);
    const b = startWorker("b", same);
    await runTogether([a, b]);
    const all = [...ops(a), ...ops(b)];
    expect(all).toHaveLength(30);
    expect(all.every((o) => o.status === 200)).toBe(true);
    expect(new Set(all.map((o) => o.text)).size).toBe(1);
    expect(q("select count(*) c from reports")).toBe(1);
    expect(q("select count(*) c from report_events")).toBe(1);
    expectConsistent();
  });

  it("the same id with different bodies from each process: one receipt, one whole body", { timeout: 40_000 }, async () => {
    const mk = (tag: string, lat: number) => Array.from({ length: 8 }, () => postOp(sos(1, { note: tag, lat })));
    const a = startWorker("a", mk("from-A", 23.7601));
    const b = startWorker("b", mk("from-B", 23.7602));
    await runTogether([a, b]);
    const all = [...ops(a), ...ops(b)];
    expect(new Set(all.map((o) => o.text)).size).toBe(1);
    expect(q("select count(*) c from reports")).toBe(1);
    // The stored row is wholly one variant, never a mix of the two bodies.
    const row = inspect((db) => db.prepare("select note, lat from reports").get()) as { note: string; lat: number };
    expect([`from-A|23.7601`, `from-B|23.7602`]).toContain(`${row.note}|${row.lat}`);
    expectConsistent();
  });

  // S7.1: every process runs the additive schema step when it first opens the file. Before S7.1 that step dropped and
  // recreated a trigger, so two processes starting together could interleave and one failed with "trigger already exists".
  it("eight processes opening the same file at once all start cleanly: no request fails on the schema step", { timeout: 40_000 }, async () => {
    const workers = Array.from({ length: 8 }, (_, n) => startWorker(`w${n}`, [postOp(sos(300 + n))]));
    await runTogether(workers);
    const all = workers.flatMap((w) => ops(w));
    expect(all.map((o) => o.status), JSON.stringify(workers.map((w) => w.stderr()))).toEqual(Array(8).fill(200));
    expect(q("select count(*) c from reports")).toBe(8);
    expectConsistent();
  });

  it("40 different reports written from both processes at once: none lost, none doubled", { timeout: 40_000 }, async () => {
    const a = startWorker("a", Array.from({ length: 20 }, (_, i) => postOp(i % 2 ? hazard(100 + i) : sos(100 + i))));
    const b = startWorker("b", Array.from({ length: 20 }, (_, i) => postOp(i % 2 ? hazard(200 + i) : sos(200 + i))));
    await runTogether([a, b]);
    expect([...ops(a), ...ops(b)].every((o) => o.status === 200)).toBe(true);
    expect(q("select count(*) c from reports")).toBe(40);
    expect(q("select count(*) c from report_events")).toBe(40);
    expectConsistent();
  });

  it("coordinator verify actions from both processes on one hazard: legal end state, a continuous event chain, no repeated events", { timeout: 40_000 }, async () => {
    expect((await postReport(new Request("http://gw.test/api/report", { method: "POST", body: JSON.stringify(hazard(1)), headers: { "content-type": "application/json" } }))).status).toBe(200);
    closeDb();
    const script = [
      { op: "verify", id: ID(1), body: { state: "confirmed" } },
      { op: "verify", id: ID(1), body: { state: "cleared", reason: "done" } },
      { op: "verify", id: ID(1), body: { state: "confirmed" } },
      { op: "verify", id: ID(1), body: { state: "cleared", reason: "done" } },
    ];
    const a = startWorker("a", script);
    const b = startWorker("b", script);
    await runTogether([a, b]);
    const statuses = [...ops(a), ...ops(b)].map((o) => o.status);
    // never 500, never a stray 503; on failure, show which answers came back and what the workers logged
    expect(statuses.every((s) => s === 200 || s === 409), JSON.stringify({ ops: [...ops(a), ...ops(b)].map((o) => [o.status, o.text, o.ms]), stderr: [a.stderr(), b.stderr()] })).toBe(true);
    expect(inspect((db) => (db.prepare("select state from reports").get() as { state: string }).state)).toBe("cleared");
    const ev = inspect((db) => db.prepare("select event, from_state, to_state from report_events where report_id = ? order by id").all(ID(1))) as { event: string; from_state: string | null; to_state: string }[];
    for (let i = 1; i < ev.length; i++) expect(ev[i].from_state).toBe(ev[i - 1].to_state);
    expect(ev.filter((e) => e.event === "clear")).toHaveLength(1);
    expect(ev.filter((e) => e.event === "confirm").length).toBeLessThanOrEqual(1);
    // S3: each state change is also in the attributed history, in the same transaction: one row per change, no more.
    const attributed = inspect((db) => db.prepare("select actor_kind, username from events where report_id = ? and type = 'status_changed'").all(ID(1))) as { actor_kind: string; username: string }[];
    expect(attributed).toHaveLength(ev.length - 1);
    expect(attributed.every((a) => a.actor_kind === "coordinator" && a.username === "test.coordinator")).toBe(true);
    expectConsistent();
  });
});

describe("lock contention and crashes", () => {
  it("a write lock held for under the busy timeout is waited out, and the report is stored", { timeout: 40_000 }, async () => {
    const w = startWorker("a", [postOp(sos(1))]);
    await w.ready;
    const holder = new Database(dbFile);
    holder.exec("begin immediate"); // take the write lock
    go();
    await new Promise((r) => setTimeout(r, 700));
    expect(ops(w)).toHaveLength(0); // still waiting on the lock
    holder.exec("commit");
    holder.close();
    expect(await w.exited).toBe(0);
    expect(ops(w)[0].status).toBe(200);
    expect(ops(w)[0].ms).toBeGreaterThanOrEqual(500);
    expect(q("select count(*) c from reports")).toBe(1);
    expectConsistent();
  });

  it("a lock held past the busy timeout gives 503 and stores nothing; the retry then succeeds with the same body", { timeout: 40_000 }, async () => {
    const w = startWorker("a", [postOp(sos(1), "during-lock")]);
    await w.ready;
    const holder = new Database(dbFile);
    holder.exec("begin immediate");
    go();
    expect(await w.exited).toBe(0); // the worker finishes by itself once its 5 s busy timeout runs out
    holder.exec("rollback");
    holder.close();
    const first = ops(w)[0];
    expect(first.status).toBe(503);
    expect(JSON.parse(first.text!)).toEqual({ error: "unavailable" });
    expect(first.ms).toBeGreaterThanOrEqual(4500); // it waited out the busy timeout first
    expect(w.stderr()).toContain("[quakeshield] /api/report 503 SQLITE_BUSY"); // and was logged as an outage, not a defect
    expect(q("select count(*) c from reports")).toBe(0);
    // The phone retries the identical POST once the gateway is reachable again.
    const retry = startWorker("b", [postOp(sos(1))]);
    await runTogether([retry]);
    expect(ops(retry)[0].status).toBe(200);
    expect(q("select count(*) c from reports")).toBe(1);
    expectConsistent();
  });

  it("a process killed with SIGKILL mid-run leaves no half-written report; a new process repeats the receipts byte for byte", { timeout: 60_000 }, async () => {
    const many = Array.from({ length: 300 }, (_, i) => postOp(i % 3 === 0 ? hazard(400 + i) : sos(400 + i)));
    const a = startWorker("a", many);
    await a.ready;
    go();
    const t0 = Date.now();
    while (ops(a).length < 15 && Date.now() - t0 < 20_000) await new Promise((r) => setTimeout(r, 10));
    expect(ops(a).length).toBeGreaterThanOrEqual(15);
    a.proc.kill("SIGKILL");
    await a.exited;
    const finished = ops(a).filter((o) => o.status === 200);
    expect(finished.length).toBeGreaterThanOrEqual(15);
    expectConsistent(); // the report in flight at the kill is either fully there or not there at all
    const stored = q("select count(*) c from reports");
    expect(stored).toBeGreaterThanOrEqual(finished.length);

    // A new process (the server restarted) gets the same phone retries.
    const b = startWorker("b", many.slice(0, finished.length));
    await runTogether([b]);
    const receipts = new Map(finished.map((o) => [o.id, o.text]));
    for (const o of ops(b)) expect(o.text, `receipt for ${o.id}`).toBe(receipts.get(o.id));
    expect(q("select count(*) c from reports")).toBeLessThanOrEqual(stored + 1); // at most the one in flight at the kill
    expectConsistent();
  });

  it("after all of that the gateway restarts cleanly: schema accepted, /api/ready is 200", { timeout: 40_000 }, async () => {
    const a = startWorker("a", Array.from({ length: 10 }, (_, i) => postOp(sos(600 + i))));
    const b = startWorker("b", Array.from({ length: 10 }, (_, i) => postOp(sos(600 + i))));
    await runTogether([a, b]);
    closeDb();
    expect(getDb().pragma("journal_mode", { simple: true })).toBe("wal");
    expect((await getReady()).status).toBe(200);
    expect(q("select count(*) c from reports")).toBe(10);
    expectConsistent();
  });
});
