import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { saveReport } from "@/lib/reports";
import { POST as postAlert } from "./alert/[id]/route";
import { POST as postReport } from "./report/route";
import { POST as postVerify } from "./verify/[id]/route";
import { EDGE_A, REAL_EDGES } from "@/lib/__fixtures__/edges";

// Retries and races. The phone sends at least once, so the gateway must give the same answer however many
// times, and however close together, the same POST arrives. The report id is the idempotency key (plan section 4).

const PIN = "race-pin-12345";
const base = {
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668,
  accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0",
};
const ID = (n: number) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6f${String(n).padStart(4, "0")}`;
const sos = (n: number, extra: object = {}) => ({ ...base, id: ID(n), kind: "sos", ...extra });
const hazard = (n: number, edge_id = EDGE_A) => ({ ...base, id: ID(n), kind: "hazard", hazard_type: "blocked", edge_id });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://gateway.test" + p, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const post = (b: unknown) => postReport(req("POST", "/api/report", b));
const verify = (id: string, b: unknown) => postVerify(req("POST", `/api/verify/${id}`, b, { "x-verifier-pin": PIN }), ctx(id));
const count = (sql: string, ...args: unknown[]) => (getDb().prepare(sql).get(...args) as { c: number }).c;

beforeEach(() => { vi.stubEnv("VERIFIER_PIN", PIN); closeDb(); });
afterEach(() => { closeDb(); vi.unstubAllEnvs(); });

describe("duplicate report POSTs", () => {
  it("25 identical POSTs at once: 25 x 200, byte-identical receipts, one row, one event", async () => {
    const responses = await Promise.all(Array.from({ length: 25 }, () => post(sos(1))));
    const texts = await Promise.all(responses.map((r) => r.text()));
    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect(new Set(texts).size).toBe(1);
    expect(count("select count(*) c from reports")).toBe(1);
    expect(count("select count(*) c from report_events")).toBe(1);
  });
  it("the same id with different bodies at once: the first receipt wins for everyone, one row", async () => {
    const bodies = Array.from({ length: 10 }, (_, i) => sos(1, { lat: 23.76 + i * 0.0001, note: `v${i}` }));
    const texts = await Promise.all((await Promise.all(bodies.map(post))).map((r) => r.text()));
    expect(new Set(texts).size).toBe(1);
    expect(count("select count(*) c from reports")).toBe(1);
  });
  it("20 different reports at once: 20 rows and 20 events, no loss", async () => {
    const res = await Promise.all(Array.from({ length: 20 }, (_, i) => post(i % 2 ? hazard(i + 1, REAL_EDGES[i % REAL_EDGES.length]) : sos(i + 1))));
    expect(res.every((r) => r.status === 200)).toBe(true);
    expect(count("select count(*) c from reports")).toBe(20);
    expect(count("select count(*) c from report_events")).toBe(20);
  });
  it("a retry after the process restarts gets the original receipt and adds nothing", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-restart-"));
    vi.stubEnv("DB_PATH", path.join(dir, "g.db"));
    closeDb();
    const first = await (await post(sos(1))).text();
    closeDb(); // the server stops
    const again = await (await post(sos(1, { note: "retry after restart" }))).text(); // the server starts; the phone retries
    expect(again).toBe(first);
    expect(count("select count(*) c from reports")).toBe(1);
    expect(count("select count(*) c from report_events")).toBe(1);
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("two connections to one database file (two processes) cannot create two rows for one id", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-two-"));
    const file = path.join(dir, "g.db");
    vi.stubEnv("DB_PATH", file);
    closeDb();
    const a = getDb();
    const b = new Database(file);
    b.pragma("busy_timeout = 5000");
    const report = { ...sos(1) } as never;
    const r1 = saveReport(a, report);
    const r2 = saveReport(b, report);
    expect(r2).toBe(r1);
    expect((b.prepare("select count(*) c from reports").get() as { c: number }).c).toBe(1);
    b.close();
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("concurrent verifier actions", () => {
  it("10 identical confirms at once: all 200, one confirm event", async () => {
    await post(hazard(1));
    const res = await Promise.all(Array.from({ length: 10 }, () => verify(ID(1), { state: "confirmed" })));
    expect(res.every((r) => r.status === 200)).toBe(true);
    expect(count("select count(*) c from report_events where report_id = ? and event = 'confirm'", ID(1))).toBe(1);
  });
  it("confirm and clear at once end in a legal state with a continuous event chain", async () => {
    await post(hazard(1));
    const res = await Promise.all([verify(ID(1), { state: "confirmed" }), verify(ID(1), { state: "cleared", reason: "done" })]);
    expect(res.every((r) => [200, 409].includes(r.status))).toBe(true);
    const state = (getDb().prepare("select state from reports where id = ?").get(ID(1)) as { state: string }).state;
    expect(["confirmed", "cleared"]).toContain(state);
    const ev = getDb().prepare("select from_state, to_state from report_events where report_id = ? order by id").all(ID(1)) as { from_state: string | null; to_state: string }[];
    for (let i = 1; i < ev.length; i++) expect(ev[i].from_state).toBe(ev[i - 1].to_state); // no gap, no backward step
    expect(ev[ev.length - 1].to_state).toBe(state);
  });
  it("10 locate requests at once: one time, one event, same answer for everyone", async () => {
    await post(sos(1));
    const res = await Promise.all(Array.from({ length: 10 }, () => postAlert(req("POST", `/api/alert/${ID(1)}`, undefined, { "x-verifier-pin": PIN }), ctx(ID(1)))));
    const bodies = await Promise.all(res.map((r) => r.text()));
    expect(new Set(bodies).size).toBe(1);
    expect(count("select count(*) c from report_events where report_id = ? and event = 'locate'", ID(1))).toBe(1);
  });
  it("clearing one edge with several open reports at once clears each once", async () => {
    await Promise.all([post(hazard(1)), post(hazard(2)), post(hazard(3))]);
    await Promise.all([verify(ID(1), { state: "cleared", reason: "done" }), verify(ID(2), { state: "cleared", reason: "done" })]);
    expect(count("select count(*) c from reports where state = 'cleared'")).toBe(3);
    expect(count("select count(*) c from report_events where event = 'clear'")).toBe(3);
  });
});
