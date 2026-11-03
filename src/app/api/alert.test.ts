import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { DELETE, GET, OPTIONS, POST as postAlert, PUT } from "./alert/[id]/route";
import { POST as postReport } from "./report/route";
import { GET as getReports } from "./reports/route";
import { GET as getStatus } from "./status/[id]/route";
import { POST as postVerify } from "./verify/[id]/route";
import { EDGE_A } from "@/lib/__fixtures__/edges";

// T17: POST /api/alert/:id (PIN) asks a phone to make a sound. It sets locate_requested_at and writes
// an event row in one transaction; a repeat changes nothing; it is not a state; state.ts is untouched.

const PIN = "alert-pin-12345";
const SOS_ID = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1d01";
const HAZ_ID = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1d02";
const UNKNOWN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SOS = {
  id: SOS_ID, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z",
  lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "bn", app_version: "0.1.0",
};
const HAZARD = { ...SOS, id: HAZ_ID, kind: "hazard", hazard_type: "blocked", edge_id: EDGE_A };

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://gateway.test" + p, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const pin = { "x-verifier-pin": PIN };
const alert = (id: string, headers: Record<string, string> = pin) => postAlert(req("POST", `/api/alert/${id}`, undefined, headers), ctx(id));
const report = (b: unknown) => postReport(req("POST", "/api/report", b));
const status = async (id: string) => (await getStatus(req("GET", `/api/status/${id}`), ctx(id))).json();
const events = (id: string) =>
  getDb().prepare("select event, from_state, to_state, at, reason from report_events where report_id = ? order by id").all(id) as { event: string; from_state: string | null; to_state: string; at: string; reason: string | null }[];

beforeEach(() => { vi.stubEnv("VERIFIER_PIN", PIN); closeDb(); });
afterEach(() => { closeDb(); vi.unstubAllEnvs(); });

describe("POST /api/alert/:id", () => {
  it("wrong or missing PIN gives 401 and changes nothing", async () => {
    await report(SOS);
    expect((await alert(SOS_ID, { "x-verifier-pin": "wrong-pin-0000" })).status).toBe(401);
    expect((await alert(SOS_ID, {})).status).toBe(401);
    expect((await status(SOS_ID)).locate_requested_at).toBeNull();
    expect(events(SOS_ID)).toHaveLength(1);
  });
  it("PIN is checked before the id: a bad id with no PIN is 401, not 400", async () => {
    expect((await alert("not-a-uuid", {})).status).toBe(401);
  });
  it("with the PIN: 200 {id, locate_requested_at}, the time is stored and /api/status returns it", async () => {
    await report(SOS);
    const res = await alert(SOS_ID);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(Object.keys(body)).toEqual(["id", "locate_requested_at"]);
    expect(body.id).toBe(SOS_ID);
    expect(body.locate_requested_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect((await status(SOS_ID)).locate_requested_at).toBe(body.locate_requested_at);
  });
  it("writes one 'locate' event row in the same transaction, state unchanged", async () => {
    await report(SOS);
    const { locate_requested_at } = await (await alert(SOS_ID)).json();
    const ev = events(SOS_ID);
    expect(ev).toHaveLength(2);
    expect(ev[1]).toEqual({ event: "locate", from_state: "received", to_state: "received", at: locate_requested_at, reason: null });
    expect((await status(SOS_ID)).state).toBe("received");
  });
  it("a repeat returns the same time and writes nothing (not a new event, not a new time)", async () => {
    await report(SOS);
    const first = await (await alert(SOS_ID)).json();
    await new Promise((r) => setTimeout(r, 5));
    const second = await (await alert(SOS_ID)).json();
    expect(second).toEqual(first);
    expect(events(SOS_ID)).toHaveLength(2);
  });
  it("is not a state: an acknowledged SOS can still be asked, and stays acknowledged", async () => {
    await report(SOS);
    await postVerify(req("POST", `/api/verify/${SOS_ID}`, { state: "acknowledged" }, pin), ctx(SOS_ID));
    const res = await alert(SOS_ID);
    expect(res.status).toBe(200);
    const s = await status(SOS_ID);
    expect(s.state).toBe("acknowledged");
    expect(s.locate_requested_at).toBeTruthy();
  });
  it("only for an SOS: a hazard gets 422, an unknown id 404, a bad id 400", async () => {
    await report(HAZARD);
    expect((await alert(HAZ_ID)).status).toBe(422);
    expect((await alert(UNKNOWN)).status).toBe(404);
    expect((await alert("not-a-uuid")).status).toBe(400);
    expect((await status(HAZ_ID)).locate_requested_at).toBeNull();
  });
  it("a report with no request shows locate_requested_at null on /api/status and /api/reports", async () => {
    await report(SOS);
    expect((await status(SOS_ID)).locate_requested_at).toBeNull();
    const rows = (await (await getReports(req("GET", "/api/reports", undefined, pin))).json()).reports;
    expect(rows[0].locate_requested_at).toBeNull();
    await alert(SOS_ID);
    const rows2 = (await (await getReports(req("GET", "/api/reports", undefined, pin))).json()).reports;
    expect(rows2[0].locate_requested_at).toBeTruthy();
  });
  it("the receipt for the SOS is still byte-identical after an alert", async () => {
    const a = await (await report(SOS)).text();
    await alert(SOS_ID);
    expect(await (await report(SOS)).text()).toBe(a);
  });
  it("other methods answer 405 with Allow and no-store, without touching the database", async () => {
    for (const h of [GET, PUT, DELETE]) {
      const res = await h();
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST, OPTIONS");
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    const opt = await OPTIONS();
    expect(opt.headers.get("allow")).toBe("POST, OPTIONS");
  });
  it("a storage fault is 503, never 500", async () => {
    await report(SOS);
    getDb().exec("drop table report_events");
    expect((await alert(SOS_ID)).status).toBe(503);
  });
});

describe("schema (version 4 added the locate column; later versions keep it)", () => {
  it("a fresh database has locate_requested_at and a version of at least 4", () => {
    const cols = (getDb().prepare("pragma table_info(reports)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain("locate_requested_at");
    expect(getDb().pragma("user_version", { simple: true })).toBeGreaterThanOrEqual(4);
  });
});
