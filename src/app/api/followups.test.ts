import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { validateReport } from "@/lib/validate";
import { signedIn } from "./__helpers__/session";
import { GET as getHazards } from "./ops/hazards/route";
import { POST as postVerify } from "./ops/reports/[id]/verify/route";
import { POST as postReport } from "./report/route";
import { EDGE_A } from "@/lib/__fixtures__/edges";

// Follow-ups R4, R5, R6, R8, R9, R10 from the T03 reviews (docs/TASKS.md). Each was picked up with a test first.
// S3: verify and hazards are the /api/ops routes with a coordinator session (the verifier PIN is retired).
const base = {
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668,
  accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0",
};
const H = (id: string, hazard_type: string, edge_id = EDGE_A) => ({ ...base, id, kind: "hazard", hazard_type, edge_id });
const ID = (n: number) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e${String(n).padStart(4, "0")}`;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://gateway.test" + p, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const report = (b: unknown) => postReport(req("POST", "/api/report", b));
let coordinator: Record<string, string>;
const verify = (id: string, b: unknown, headers: Record<string, string> = coordinator) => postVerify(req("POST", `/api/ops/reports/${id}/verify`, b, headers), ctx(id));
const hazards = () => getHazards(req("GET", "/api/ops/hazards", undefined, coordinator));

beforeEach(() => { closeDb(); coordinator = signedIn(); });
afterEach(() => { closeDb(); vi.unstubAllEnvs(); });

describe("R4: clearing a hazard whose edge_id is null", () => {
  it("never answers 200 'cleared' while leaving the row untouched", async () => {
    await report(H(ID(1), "blocked"));
    getDb().prepare("update reports set edge_id = null where id = ?").run(ID(1)); // unreachable through the API
    const res = await verify(ID(1), { state: "cleared", reason: "done" });
    const state = (getDb().prepare("select state from reports where id = ?").get(ID(1)) as { state: string }).state;
    if (res.status === 200) expect(state).toBe("cleared");
    else expect(state).toBe("received");
    expect(res.status === 200 && state !== "cleared").toBe(false);
  });
  it("clears just that row, with its own event", async () => {
    await report(H(ID(1), "blocked"));
    getDb().prepare("update reports set edge_id = null where id = ?").run(ID(1));
    const res = await verify(ID(1), { state: "cleared", reason: "done" });
    expect(res.status).toBe(200);
    expect((getDb().prepare("select count(*) c from report_events where report_id = ? and event = 'clear'").get(ID(1)) as { c: number }).c).toBe(1);
  });
});

describe("R5: an old-schema file is refused before anything writes to it", () => {
  it("leaves the journal mode in the file header unchanged", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-r5-"));
    const file = path.join(dir, "old.db");
    const old = new Database(file);
    old.exec("create table reports (id text primary key)");
    old.pragma("user_version = 2");
    old.close();
    const before = fs.readFileSync(file);
    vi.stubEnv("DB_PATH", file);
    closeDb();
    expect(() => getDb()).toThrow(/schema version 2/);
    const after = fs.readFileSync(file);
    // Bytes 18 and 19 of the header are 1 for a rollback-journal file and 2 for WAL.
    expect(after[18]).toBe(before[18]);
    expect(after[19]).toBe(before[19]);
    expect(Buffer.compare(before, after)).toBe(0);
    expect(fs.existsSync(file + "-wal")).toBe(false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("R6: /api/ops/hazards with two reports on one edge", () => {
  it("hazard_type is from the newest report and received_at from the earliest, at the strongest state", async () => {
    await report(H(ID(1), "blocked"));
    const first = (getDb().prepare("select received_at from reports where id = ?").get(ID(1)) as { received_at: string }).received_at;
    await new Promise((r) => setTimeout(r, 5));
    await report(H(ID(2), "flood"));
    const rows = (await (await hazards()).json()).hazards;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ edge_id: EDGE_A, hazard_type: "flood", state: "received", received_at: first, report_count: 2 });
  });
  it("at the confirmed state, the confirmed reports decide the type and the time", async () => {
    await report(H(ID(1), "blocked"));
    await new Promise((r) => setTimeout(r, 5));
    await report(H(ID(2), "flood"));
    await verify(ID(1), { state: "confirmed" });
    const rows = (await (await hazards()).json()).hazards;
    expect(rows[0]).toMatchObject({ state: "confirmed", hazard_type: "blocked", report_count: 2 });
  });
});

describe("R8: impossible calendar days and times", () => {
  const ok = (created_at: string) => validateReport({ ...base, id: ID(9), kind: "sos", created_at });
  it("refuses 31 February and names created_at", () => {
    const r = ok("2026-02-31T10:00:00Z");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("created_at");
  });
  it.each(["2026-04-31T10:00:00Z", "2026-13-01T10:00:00Z", "2026-00-10T10:00:00Z", "2026-11-00T10:00:00Z", "2026-11-03T24:00:00Z", "2026-11-03T10:60:00Z", "2026-11-03T10:00:60Z", "2026-02-29T10:00:00Z"])("refuses %s", (v) => {
    expect(ok(v).ok).toBe(false);
  });
  it.each(["2026-02-28T10:00:00Z", "2028-02-29T10:00:00Z", "2026-11-03T23:59:59Z", "2026-11-03T10:00:00+06:00", "2026-11-03T10:00Z", "2026-11-03T10:00:00.123Z"])("still accepts %s", (v) => {
    expect(ok(v).ok).toBe(true);
  });
});

describe("R9: the session is checked before the id", () => {
  it("a bad id with an unknown session, or no session, is 401, not 400", async () => {
    expect((await verify("not-a-uuid", { state: "confirmed" }, { origin: coordinator.origin, cookie: "qs_session=wrong-token" })).status).toBe(401);
    expect((await verify("not-a-uuid", { state: "confirmed" }, { origin: coordinator.origin })).status).toBe(401);
    expect((await verify("not-a-uuid", { state: "confirmed" })).status).toBe(400);
  });
});

describe("R10: the receipt's on-disk promise", () => {
  it("a file database runs with synchronous = FULL (2)", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-r10-"));
    vi.stubEnv("DB_PATH", path.join(dir, "g.db"));
    closeDb();
    expect(getDb().pragma("synchronous", { simple: true })).toBe(2);
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
