import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { EDGE_A } from "@/lib/__fixtures__/edges";
import { signedIn } from "./__helpers__/session";
import { GET as getHazards } from "./ops/hazards/route";
import { POST as postVerify } from "./ops/reports/[id]/verify/route";
import { POST as postReport } from "./report/route";

// Sprint checks for R4, R6 and R9 beyond the first fixes (3db1f64): unknown targets, deterministic ties, auth ordering.
// S3: verify and hazards moved under /api/ops and take a coordinator session instead of the retired verifier PIN.
const base = {
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668,
  accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0",
};
const ID = (n: number) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f71${String(n).padStart(4, "0")}`;
const UNKNOWN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://gateway.test" + p, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const post = (b: unknown) => postReport(req("POST", "/api/report", b));
const verify = (id: string, b: unknown, headers: Record<string, string>) => postVerify(req("POST", `/api/ops/reports/${id}/verify`, b, headers), ctx(id));
const hazardsGet = () => getHazards(req("GET", "/api/ops/hazards", undefined, good));
let good: Record<string, string>;
const count = (sql: string, ...a: unknown[]) => (getDb().prepare(sql).get(...a) as { c: number }).c;

beforeEach(() => { closeDb(); good = signedIn(); });
afterEach(() => { closeDb(); vi.unstubAllEnvs(); });

describe("R4: a clear that matches nothing never reports success", () => {
  it("clearing an unknown id is 404 and writes no event and no state", async () => {
    await post({ ...base, id: ID(1), kind: "hazard", hazard_type: "blocked", edge_id: EDGE_A });
    const before = count("select count(*) c from report_events");
    const res = await verify(UNKNOWN, { state: "cleared", reason: "done" }, good);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found", reason: "no report with that id" });
    expect(count("select count(*) c from report_events")).toBe(before);
    expect(count("select count(*) c from reports where state != 'received'")).toBe(0);
  });
  it("clearing an SOS is 422 and leaves it untouched", async () => {
    await post({ ...base, id: ID(2), kind: "sos" });
    const res = await verify(ID(2), { state: "cleared", reason: "done" }, good);
    expect(res.status).toBe(422);
    expect(count("select count(*) c from report_events where report_id = ?", ID(2))).toBe(1);
  });
});

describe("R6: the choice between reports is deterministic, even on a tie", () => {
  it("two reports with the same received_at: the later row decides hazard_type, every time", async () => {
    await post({ ...base, id: ID(3), kind: "hazard", hazard_type: "blocked", edge_id: EDGE_A });
    await post({ ...base, id: ID(4), kind: "hazard", hazard_type: "flood", edge_id: EDGE_A });
    getDb().prepare("update reports set received_at = '2026-11-03T10:00:00.000Z'").run();
    for (let i = 0; i < 3; i++) {
      const rows = (await (await hazardsGet()).json()).hazards;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ hazard_type: "flood", received_at: "2026-11-03T10:00:00.000Z", report_count: 2 });
    }
  });
  it("rows come back ordered by edge_id", async () => {
    const { REAL_EDGES } = await import("@/lib/__fixtures__/edges");
    for (const [i, e] of [...REAL_EDGES.slice(0, 4)].reverse().entries()) await post({ ...base, id: ID(10 + i), kind: "hazard", hazard_type: "blocked", edge_id: e });
    const ids = (await (await hazardsGet()).json()).hazards.map((h: { edge_id: string }) => h.edge_id);
    expect(ids).toEqual([...ids].sort());
  });
});

describe("R9: the session is checked before the id", () => {
  // S3: the alert/locate route and its cases were retired (not in plan v7); the PIN cases became session cases.
  it.each([
    ["no session, malformed id", () => ({ origin: good.origin }), "not-a-uuid", 401],
    ["foreign session token, malformed id", () => ({ origin: good.origin, cookie: "qs_session=not-a-real-token" }), "not-a-uuid", 401],
    ["no session, unknown id", () => ({ origin: good.origin }), UNKNOWN, 401],
    ["foreign Origin, unknown id", () => ({ cookie: good.cookie, origin: "http://evil.test" }), UNKNOWN, 403],
    ["a field responder, unknown id", () => signedIn("field_responder"), UNKNOWN, 403],
    ["coordinator, malformed id", () => good, "not-a-uuid", 400],
    ["coordinator, unknown id", () => good, UNKNOWN, 404],
  ] as const)("%s", async (_n, headers, id, expected) => {
    expect((await verify(id, { state: "confirmed" }, { ...headers() })).status).toBe(expected);
  });
  it("no session does not reveal whether the id exists", async () => {
    await post({ ...base, id: ID(5), kind: "sos" });
    const a = await verify(ID(5), { state: "acknowledged" }, { origin: good.origin });
    const b = await verify(UNKNOWN, { state: "acknowledged" }, { origin: good.origin });
    expect(a.status).toBe(b.status);
    expect(await a.text()).toBe(await b.text());
  });
});
