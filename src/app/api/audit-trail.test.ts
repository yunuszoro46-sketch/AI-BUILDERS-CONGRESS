import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { signedIn } from "./__helpers__/session";
import { GET as getHazards } from "./ops/hazards/route";
import { POST as postVerify } from "./ops/reports/[id]/verify/route";
import { POST as postReport } from "./report/route";
import { GET as getStatus } from "./status/[id]/route";
import { EDGE_A, EDGE_B } from "@/lib/__fixtures__/edges";

// Batch 2 of the T01-T03 audit fixes: F-5 (event log), F-1 (clear per edge), F-11 (server_time).
// Expected behaviour comes from plan section 4, "Gateway API contract" and "State machine contract".
// S3: verify and hazards are the /api/ops routes with a coordinator session (the verifier PIN is retired).
const A = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a0a"; // hazard on edge 100-200-0, will be confirmed
const B = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a0b"; // hazard on the same edge, stays received
const C = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a0c"; // hazard on another edge
const D = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a0d"; // an SOS
const E = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a0e"; // a later hazard on the cleared edge

const SOS = {
  id: D,
  kind: "sos",
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10",
  created_at: "2026-11-02T10:00:00Z",
  lat: 23.7465,
  lon: 90.376,
  accuracy_m: 12,
  location_source: "gnss",
  lang: "bn",
  app_version: "0.1.0",
};
const hazard = (id: string, edge_id = EDGE_A, hazard_type = "blocked") => ({ ...SOS, id, kind: "hazard", hazard_type, edge_id });

const BASE = "http://gateway.test";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(BASE + path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const report = (body: unknown) => postReport(req("POST", "/api/report", body));
let coordinator: Record<string, string>;
const verify = (id: string, body: unknown, headers: Record<string, string> = coordinator) =>
  postVerify(req("POST", `/api/ops/reports/${id}/verify`, body, headers), ctx(id));
const status = (id: string) => getStatus(req("GET", `/api/status/${id}`), ctx(id));
const hazards = async () => (await getHazards(req("GET", "/api/ops/hazards", undefined, coordinator))).json();

type EventRow = { report_id: string; event: string; from_state: string | null; to_state: string; at: string; reason: string | null };
const events = (id?: string): EventRow[] =>
  (id
    ? getDb().prepare("select report_id, event, from_state, to_state, at, reason from report_events where report_id = ? order by id").all(id)
    : getDb().prepare("select report_id, event, from_state, to_state, at, reason from report_events order by id").all()) as EventRow[];
const stateOf = (id: string) => (getDb().prepare("select state from reports where id = ?").get(id) as { state: string }).state;

beforeEach(() => {
  closeDb();
  coordinator = signedIn();
});
afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("T14: Clear is per edge", () => {
  it("an edge with confirmed A and received B disappears from /api/hazards after one Clear", async () => {
    await report(hazard(A));
    await report(hazard(B, EDGE_A, "flood"));
    await verify(A, { state: "confirmed" });
    expect((await hazards()).hazards).toHaveLength(1); // the edge is listed, as confirmed

    const res = await verify(A, { state: "cleared", reason: "removed" });
    expect(res.status).toBe(200);

    expect((await hazards()).hazards).toEqual([]);
    expect(stateOf(A)).toBe("cleared");
    expect(stateOf(B)).toBe("cleared");
  });

  it("3 event rows exist for confirm-then-clear on A, and B's clear is one row of its own", async () => {
    await report(hazard(A));
    await report(hazard(B));
    await verify(A, { state: "confirmed" });
    await verify(A, { state: "cleared", reason: "removed" });

    const a = events(A);
    expect(a.map((e) => [e.event, e.from_state, e.to_state, e.reason])).toEqual([
      ["gateway_receipt", null, "received", null],
      ["confirm", "received", "confirmed", null],
      ["clear", "confirmed", "cleared", "removed"],
    ]);
    expect(a).toHaveLength(3);
    for (const e of a) expect(Number.isNaN(Date.parse(e.at))).toBe(false);

    expect(events(B).map((e) => [e.event, e.from_state, e.to_state, e.reason])).toEqual([
      ["gateway_receipt", null, "received", null],
      ["clear", "received", "cleared", "removed"],
    ]);
  });

  it("clearing through B (the unconfirmed one) clears A too", async () => {
    await report(hazard(A));
    await report(hazard(B));
    await verify(A, { state: "confirmed" });
    expect((await verify(B, { state: "cleared", reason: "removed" })).status).toBe(200);
    expect(stateOf(A)).toBe("cleared");
    expect(stateOf(B)).toBe("cleared");
    expect((await hazards()).hazards).toEqual([]);
  });

  it("other edges and SOS reports are left alone", async () => {
    await report(hazard(A));
    await report(hazard(C, EDGE_B, "flood"));
    await report(SOS);
    await verify(A, { state: "cleared", reason: "removed" });
    expect(stateOf(C)).toBe("received");
    expect(stateOf(D)).toBe("received");
    expect((await hazards()).hazards.map((h: { edge_id: string }) => h.edge_id)).toEqual([EDGE_B]);
  });

  it("every cleared report on the edge gets the same reason and the same time", async () => {
    await report(hazard(A));
    await report(hazard(B));
    await verify(A, { state: "confirmed" });
    await verify(A, { state: "cleared", reason: "removed" });
    const rows = getDb().prepare("select cleared_reason, state_changed_at from reports where state = 'cleared'").all() as { cleared_reason: string; state_changed_at: string }[];
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.cleared_reason))).toEqual(new Set(["removed"]));
    expect(new Set(rows.map((r) => r.state_changed_at)).size).toBe(1);
  });

  it("a repeat Clear changes nothing and writes no new event rows", async () => {
    await report(hazard(A));
    await verify(A, { state: "cleared", reason: "removed" });
    const before = events().length;
    const again = await verify(A, { state: "cleared", reason: "different" });
    expect(again.status).toBe(200);
    expect(events()).toHaveLength(before);
    expect((getDb().prepare("select cleared_reason from reports where id = ?").get(A) as { cleared_reason: string }).cleared_reason).toBe("removed");
  });

  it("a later report on a cleared edge is a new report and is not touched by the old Clear", async () => {
    await report(hazard(A));
    await verify(A, { state: "cleared", reason: "removed" });
    await report(hazard(E));
    expect(stateOf(E)).toBe("received");
    expect((await hazards()).hazards).toMatchObject([{ edge_id: EDGE_A, state: "received", report_count: 1 }]);
    await verify(A, { state: "cleared", reason: "again" }); // A is already cleared: a repeat
    expect(stateOf(E)).toBe("received");
  });

  it("clear still needs a hazard and a one-word reason", async () => {
    await report(SOS);
    await report(hazard(A));
    expect((await verify(D, { state: "cleared", reason: "removed" })).status).toBe(422);
    expect((await verify(A, { state: "cleared" })).status).toBe(400);
    expect((await verify(A, { state: "cleared", reason: "two words" })).status).toBe(400);
    expect(stateOf(A)).toBe("received");
  });
});

describe("F-5: an event row is written in the same transaction as every insert and update", () => {
  it("a new report writes one gateway_receipt event; a repeat POST writes none", async () => {
    await report(hazard(A));
    await report(hazard(A));
    await report({ ...hazard(A), note: "changed" });
    expect(events(A)).toHaveLength(1);
    expect(events(A)[0]).toMatchObject({ event: "gateway_receipt", from_state: null, to_state: "received", reason: null });
    const receipt = JSON.parse((getDb().prepare("select receipt from reports where id = ?").get(A) as { receipt: string }).receipt);
    expect(events(A)[0].at).toBe(receipt.received_at);
  });

  it("acknowledging an SOS writes one acknowledge event", async () => {
    await report(SOS);
    await verify(D, { state: "acknowledged" });
    await verify(D, { state: "acknowledged" }); // repeat
    expect(events(D).map((e) => [e.event, e.from_state, e.to_state])).toEqual([
      ["gateway_receipt", null, "received"],
      ["acknowledge", "received", "acknowledged"],
    ]);
    // S3: the same change is in the attributed history once, naming the signed-in coordinator.
    const attributed = getDb().prepare("select actor_kind, username, from_value, to_value from events where report_id = ? and type = 'status_changed'").all(D);
    expect(attributed).toEqual([{ actor_kind: "coordinator", username: "test.coordinator", from_value: "report received", to_value: "report acknowledged" }]);
  });

  it("rejected requests write no event and change no state (401, 403, 400, 404, 409, 422)", async () => {
    await report(SOS);
    await report(hazard(A));
    await verify(A, { state: "confirmed" });
    await verify(A, { state: "cleared", reason: "removed" });
    const before = events().length;
    expect((await verify(D, { state: "confirmed" })).status).toBe(422);
    expect((await verify(A, { state: "acknowledged" })).status).toBe(422);
    expect((await verify(A, { state: "confirmed" })).status).toBe(409);
    expect((await verify(D, { state: "acknowledged" }, { origin: coordinator.origin })).status).toBe(401);
    expect((await verify(D, { state: "acknowledged" }, { ...coordinator, origin: "http://evil.test" })).status).toBe(403);
    expect((await verify(D, { state: "acknowledged" }, signedIn("field_responder"))).status).toBe(403);
    expect((await verify(D, { state: "bogus" })).status).toBe(400);
    expect((await verify("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1aff", { state: "confirmed" })).status).toBe(404);
    expect(events()).toHaveLength(before);
    expect(stateOf(D)).toBe("received");
    expect((getDb().prepare("select count(*) c from events where report_id = ? and type = 'status_changed'").get(D) as { c: number }).c).toBe(0);
  });

  it("if the event row cannot be written, the new report is not stored", async () => {
    getDb().exec("create trigger boom_insert before insert on report_events when new.event = 'gateway_receipt' begin select raise(abort, 'boom'); end");
    const res = await report(hazard(A));
    expect(res.status).toBe(503);
    expect((getDb().prepare("select count(*) as c from reports").get() as { c: number }).c).toBe(0);
    expect(events()).toHaveLength(0);
  });

  it("if the event row cannot be written, the state change is rolled back, for every report on the edge", async () => {
    await report(hazard(A));
    await report(hazard(B));
    await verify(A, { state: "confirmed" });
    getDb().exec("create trigger boom_clear before insert on report_events when new.event = 'clear' begin select raise(abort, 'boom'); end");
    const before = events().length;
    const res = await verify(A, { state: "cleared", reason: "removed" });
    expect(res.status).toBe(503);
    expect(stateOf(A)).toBe("confirmed");
    expect(stateOf(B)).toBe("received");
    expect(events()).toHaveLength(before);
    expect((getDb().prepare("select count(*) as c from reports where cleared_reason is not null").get() as { c: number }).c).toBe(0);
  });

  it("if the second report's event fails mid-way, the first report's clear is rolled back too", async () => {
    await report(hazard(A));
    await report(hazard(B));
    getDb().exec(`create trigger boom_b before insert on report_events when new.event = 'clear' and new.report_id = '${B}' begin select raise(abort, 'boom'); end`);
    const res = await verify(A, { state: "cleared", reason: "removed" });
    expect(res.status).toBe(503);
    expect(stateOf(A)).toBe("received");
    expect(stateOf(B)).toBe("received");
    expect(events().filter((e) => e.event === "clear")).toHaveLength(0);
  });

  it("an event cannot point at a report that does not exist (foreign key)", () => {
    expect(() =>
      getDb().prepare("insert into report_events (report_id, event, from_state, to_state, at) values (?, 'confirm', 'received', 'confirmed', ?)").run(A, new Date().toISOString()),
    ).toThrow();
  });
});

describe("F-11: server_time on status and ops hazards only", () => {
  const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

  it("GET /api/status/:id has server_time, taken at response time, not stored", async () => {
    await report(SOS);
    const first = await (await status(D)).json();
    await new Promise((r) => setTimeout(r, 15));
    const second = await (await status(D)).json();
    expect(first.server_time).toMatch(ISO);
    expect(Date.parse(second.server_time)).toBeGreaterThan(Date.parse(first.server_time));
    expect(first.received_at).toBe(second.received_at);
  });

  it("GET /api/ops/hazards has server_time, equal to as_of", async () => {
    const body = await hazards();
    expect(body.server_time).toMatch(ISO);
    expect(body.server_time).toBe(body.as_of);
  });

  it("the POST receipt is unchanged: four fields, no server_time, byte-identical on a repeat", async () => {
    const first = await (await report(SOS)).text();
    await new Promise((r) => setTimeout(r, 15));
    const second = await (await report(SOS)).text();
    expect(second).toBe(first);
    expect(Object.keys(JSON.parse(first))).toEqual(["node", "id", "state", "received_at"]);
  });

  // S3: "GET /api/reports is not given server_time" was retired with the PIN route /api/reports (no replacement).
});
