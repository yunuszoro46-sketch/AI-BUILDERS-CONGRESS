import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { GET as getHazards } from "./hazards/route";
import { POST as postReport } from "./report/route";
import { GET as getReports } from "./reports/route";
import { GET as getStatus } from "./status/[id]/route";
import { POST as postVerify } from "./verify/[id]/route";
import { EDGE_A, EDGE_B } from "@/lib/__fixtures__/edges";

// Expected behaviour comes from docs/MASTER-PLAN-v3.md section 4, "Gateway API contract (T03)".
// Handlers are called directly with real Request objects against a real in-memory SQLite DB.

const PIN = "test-pin-1234";
const ID1 = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a01";
const ID2 = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a02";
const ID3 = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a03";
const UNKNOWN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const SOS = {
  id: ID1,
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
const HAZARD = { ...SOS, id: ID2, kind: "hazard", hazard_type: "blocked", edge_id: EDGE_A };

const BASE = "http://gateway.test";

function req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const raw = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
  return new Request(BASE + path, { method, body: raw, headers: { "content-type": "application/json", ...headers } });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const pinHeader = { "x-verifier-pin": PIN };

const report = (body: unknown) => postReport(req("POST", "/api/report", body));
const status = (id: string) => getStatus(req("GET", `/api/status/${id}`), ctx(id));
const verify = (id: string, body: unknown, headers: Record<string, string> = pinHeader) =>
  postVerify(req("POST", `/api/verify/${id}`, body, headers), ctx(id));
const reports = (headers: Record<string, string> = pinHeader) => getReports(req("GET", "/api/reports", undefined, headers));
const hazards = () => getHazards();
const rowCount = () => (getDb().prepare("select count(*) as c from reports").get() as { c: number }).c;

beforeEach(() => {
  vi.stubEnv("VERIFIER_PIN", PIN);
  closeDb();
});
afterEach(() => {
  closeDb();
  vi.unstubAllEnvs();
});

describe("POST /api/report: receipt", () => {
  it("returns 200 and the receipt: node, id, state, received_at, in that order", async () => {
    const res = await report(SOS);
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text);
    expect(Object.keys(body)).toEqual(["node", "id", "state", "received_at"]);
    expect(body.node).toBe("gateway");
    expect(body.id).toBe(ID1);
    expect(body.state).toBe("received");
    expect(body.received_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Number.isNaN(Date.parse(body.received_at))).toBe(false);
  });

  it("is JSON and never cached", async () => {
    const res = await report(SOS);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("T4: ten POSTs of one id give 1 row and 10 byte-identical receipts", async () => {
    const texts: string[] = [];
    for (let i = 0; i < 10; i++) {
      const res = await report(SOS);
      expect(res.status).toBe(200);
      texts.push(await res.text());
    }
    expect(new Set(texts).size).toBe(1);
    expect(rowCount()).toBe(1);
  });

  it("a repeat of one id with a different body returns the original receipt and changes nothing", async () => {
    const first = await (await report({ ...SOS, note: "original" })).text();
    const again = await (await report({ ...SOS, note: "changed", lat: 1, kind: "sos" })).text();
    expect(again).toBe(first);
    const row = getDb().prepare("select note, lat from reports where id = ?").get(ID1) as { note: string; lat: number };
    expect(row).toEqual({ note: "original", lat: 23.7465 });
  });

  it("received_at is set by the gateway, not taken from the phone", async () => {
    const before = Date.now();
    const body = await (await report({ ...SOS, received_at: "1999-01-01T00:00:00Z" })).json();
    const t = Date.parse(body.received_at);
    expect(t).toBeGreaterThanOrEqual(before - 1000);
    expect(t).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("a phone cannot choose its own state: a client-supplied state is ignored", async () => {
    await report({ ...HAZARD, state: "confirmed", cleared_reason: "x" });
    expect((await (await status(ID2)).json()).state).toBe("received");
  });

  it("stores the report so /api/reports shows it", async () => {
    await report({ ...SOS, note: "second floor", people: "2-5", situation: "trapped" });
    const list = (await (await reports()).json()).reports;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: ID1, kind: "sos", state: "received", note: "second floor", people: "2-5" });
  });
});

describe("POST /api/report: bad input is 400 with a reason, never 500", () => {
  async function expect400(res: Response) {
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(typeof body.error).toBe("string");
    expect(typeof body.reason).toBe("string");
    expect(body.reason.length).toBeGreaterThan(0);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(rowCount()).toBe(0);
  }

  it("malformed JSON", async () => expect400(await report("{not json")));
  it("empty body", async () => expect400(await postReport(new Request(BASE + "/api/report", { method: "POST" }))));
  it.each([["array", "[]"], ["null", "null"], ["string", '"hi"'], ["number", "5"]])("a %s body", async (_n, raw) =>
    expect400(await report(raw)),
  );
  it("a body over 16 KB", async () => expect400(await report({ ...SOS, note: "a".repeat(20000) })));
  it("an invalid field names the field", async () => {
    const res = await report({ ...SOS, lat: 123 });
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toContain("lat");
  });
  it("a hazard with no edge_id", async () => expect400(await report({ ...HAZARD, edge_id: undefined })));
  it("an SOS carrying a hazard_type", async () => expect400(await report({ ...SOS, hazard_type: "flood" })));

  it("never answers 5xx to a pile of garbage", async () => {
    const garbage: unknown[] = [
      "\u0000", "{", "{}", '{"id":1}', '{"id":{"a":1}}', '{"__proto__":{"x":1}}',
      JSON.stringify({ ...SOS, id: "'; drop table reports;--" }),
      JSON.stringify({ ...SOS, lat: 1e999 }),
      "\ud800",
    ];
    for (const g of garbage) {
      const res = await report(g);
      expect(res.status).toBeLessThan(500);
    }
    expect(getDb().prepare("select count(*) as c from reports").get()).toEqual({ c: 0 });
  });

  it("a stored note with SQL in it is stored as plain text", async () => {
    const note = "x'); drop table reports;--";
    expect((await report({ ...SOS, note })).status).toBe(200);
    expect((getDb().prepare("select note from reports").get() as { note: string }).note).toBe(note);
  });
});

describe("POST /api/report: a storage fault is 503, not 500 and not 400", () => {
  it("tells the phone to retry and does not call the report malformed", async () => {
    vi.stubEnv("DB_PATH", "/nonexistent-dir/for/quakeshield/gateway.db");
    closeDb();
    const res = await report(SOS);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("unavailable");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("GET /api/status/[id]", () => {
  it("returns the node, id, kind, state and receipt time", async () => {
    const receipt = await (await report(SOS)).json();
    const res = await status(ID1);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      node: "gateway",
      id: ID1,
      kind: "sos",
      state: "received",
      received_at: receipt.received_at,
      locate_requested_at: null, // added by T17
      server_time: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
    });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("reflects a verifier's change", async () => {
    await report(SOS);
    await verify(ID1, { state: "acknowledged" });
    expect((await (await status(ID1)).json()).state).toBe("acknowledged");
  });

  it("404 for an unknown id", async () => {
    const res = await status(UNKNOWN);
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("not_found");
  });

  it("400 for something that is not a UUID", async () => {
    expect((await status("nope")).status).toBe(400);
    expect((await status("1 or 1=1")).status).toBe(400);
  });
});

describe("GET /api/hazards", () => {
  it("empty gateway: the as_of and hazards shape, no rows", async () => {
    const res = await hazards();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["as_of", "hazards", "server_time"]);
    expect(body.hazards).toEqual([]);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("one received hazard is one row with the contract fields; an SOS is not a hazard", async () => {
    const receipt = await (await report(HAZARD)).json();
    await report(SOS);
    const body = await (await hazards()).json();
    expect(body.hazards).toEqual([
      { edge_id: EDGE_A, hazard_type: "blocked", state: "received", received_at: receipt.received_at, report_count: 1 },
    ]);
  });

  it("two reports on one edge are one row with report_count 2", async () => {
    await report(HAZARD);
    await report({ ...HAZARD, id: ID3, device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e11" });
    const rows = (await (await hazards()).json()).hazards;
    expect(rows).toHaveLength(1);
    expect(rows[0].report_count).toBe(2);
    expect(rows[0].state).toBe("received");
  });

  it("T9: confirmed beats received on the same edge, whichever report arrived first", async () => {
    await report(HAZARD);
    await report({ ...HAZARD, id: ID3 });
    await verify(ID2, { state: "confirmed" });
    expect((await (await hazards()).json()).hazards[0].state).toBe("confirmed");
    // a late extra report on the edge cannot weaken it
    await report({ ...HAZARD, id: "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a04" });
    const rows = (await (await hazards()).json()).hazards;
    expect(rows).toHaveLength(1);
    expect(rows[0].state).toBe("confirmed");
    expect(rows[0].report_count).toBe(3);
  });

  it("different edges are different rows", async () => {
    await report(HAZARD);
    await report({ ...HAZARD, id: ID3, edge_id: EDGE_B, hazard_type: "flood" });
    const rows = (await (await hazards()).json()).hazards;
    expect(rows.map((r: { edge_id: string }) => r.edge_id).sort()).toEqual([EDGE_A, EDGE_B]);
  });

  it("T14: a cleared hazard is omitted", async () => {
    await report(HAZARD);
    await verify(ID2, { state: "confirmed" });
    await verify(ID2, { state: "cleared", reason: "removed" });
    expect((await (await hazards()).json()).hazards).toEqual([]);
  });

  it("Clear is per edge: clearing one report clears every open report on that edge", async () => {
    await report(HAZARD);
    await report({ ...HAZARD, id: ID3 });
    await verify(ID2, { state: "confirmed" });
    await verify(ID2, { state: "cleared", reason: "removed" });
    expect((await (await hazards()).json()).hazards).toEqual([]);
    expect((await (await status(ID3)).json()).state).toBe("cleared");
  });

  it("needs no PIN", async () => {
    expect((await getHazards()).status).toBe(200);
  });
});

describe("GET /api/reports: needs the PIN", () => {
  it.each([
    ["no header", {}],
    ["wrong pin", { "x-verifier-pin": "wrong" }],
    ["empty pin", { "x-verifier-pin": "" }],
    ["the pin with extra characters", { "x-verifier-pin": PIN + "x" }],
    ["a prefix of the pin", { "x-verifier-pin": PIN.slice(0, -1) }],
  ])("401 with %s", async (_n, headers) => {
    await report(SOS);
    const res = await reports(headers);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(JSON.stringify(await res.json())).not.toContain(ID1);
  });

  it("a PIN in a query string is not accepted", async () => {
    const res = await getReports(req("GET", `/api/reports?pin=${PIN}`));
    expect(res.status).toBe(401);
  });

  async function expectAllPinRoutes401() {
    expect((await reports({ "x-verifier-pin": "" })).status).toBe(401);
    expect((await reports({})).status).toBe(401);
    expect((await verify(ID1, { state: "acknowledged" }, { "x-verifier-pin": "" })).status).toBe(401);
    expect((await verify(ID1, { state: "acknowledged" }, {})).status).toBe(401);
  }

  it("401 for every PIN route when VERIFIER_PIN is empty", async () => {
    vi.stubEnv("VERIFIER_PIN", "");
    await report(SOS);
    await expectAllPinRoutes401();
    expect((await (await status(ID1)).json()).state).toBe("received");
  });

  it("401 for every PIN route when VERIFIER_PIN is unset", async () => {
    delete process.env.VERIFIER_PIN;
    await report(SOS);
    await expectAllPinRoutes401();
    expect((await (await status(ID1)).json()).state).toBe("received");
  });

  it("200 with the PIN: newest received_at first, with the fields the dashboard needs", async () => {
    await report(SOS);
    await new Promise((r) => setTimeout(r, 5));
    await report(HAZARD);
    await verify(ID2, { state: "confirmed" });
    await verify(ID2, { state: "cleared", reason: "removed" });
    const res = await reports();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.as_of).toBe("string");
    expect(body.reports.map((r: { id: string }) => r.id)).toEqual([ID2, ID1]);
    expect(body.reports[0]).toMatchObject({
      id: ID2, kind: "hazard", state: "cleared", cleared_reason: "removed",
      created_at: "2026-11-02T10:00:00Z", edge_id: EDGE_A, hazard_type: "blocked",
    });
    expect(typeof body.reports[0].received_at).toBe("string");
  });
});

describe("POST /api/verify/[id]: PIN and request checks", () => {
  it.each([
    ["no header", {}],
    ["wrong pin", { "x-verifier-pin": "wrong" }],
  ])("401 with %s, and the report is unchanged", async (_n, headers) => {
    await report(SOS);
    const res = await verify(ID1, { state: "acknowledged" }, headers);
    expect(res.status).toBe(401);
    expect((await (await status(ID1)).json()).state).toBe("received");
  });

  it("401 comes before everything else: unknown id, bad JSON, bad state", async () => {
    expect((await verify(UNKNOWN, { state: "confirmed" }, {})).status).toBe(401);
    expect((await verify(ID1, "{bad", {})).status).toBe(401);
    expect((await verify(ID1, { state: "bogus" }, {})).status).toBe(401);
  });

  it("T6: a wrong PIN can never confirm a hazard", async () => {
    await report(HAZARD);
    expect((await verify(ID2, { state: "confirmed" }, { "x-verifier-pin": "guess" })).status).toBe(401);
    expect((await (await hazards()).json()).hazards[0].state).toBe("received");
  });

  it("400 for invalid JSON", async () => {
    await report(SOS);
    expect((await verify(ID1, "{bad")).status).toBe(400);
  });

  it.each([
    ["missing", {}],
    ["received", { state: "received" }],
    ["gateway", { state: "gateway" }],
    ["saved", { state: "saved" }],
    ["unknown word", { state: "bogus" }],
    ["a number", { state: 5 }],
    ["null", { state: null }],
  ])("400 for state %s", async (_n, body) => {
    await report(SOS);
    const res = await verify(ID1, body);
    expect(res.status).toBe(400);
    expect(typeof (await res.json()).reason).toBe("string");
  });

  it("404 for an unknown id", async () => {
    expect((await verify(UNKNOWN, { state: "confirmed" })).status).toBe(404);
  });

  it("400 for an id that is not a UUID", async () => {
    expect((await verify("nope", { state: "confirmed" })).status).toBe(400);
  });
});

describe("POST /api/verify/[id]: lifecycle via transition()", () => {
  it("SOS: received to acknowledged", async () => {
    await report(SOS);
    const res = await verify(ID1, { state: "acknowledged" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ id: ID1, state: "acknowledged" });
    expect(typeof body.state_changed_at).toBe("string");
  });

  it("hazard: received to confirmed to cleared, with the reason stored", async () => {
    await report(HAZARD);
    expect((await verify(ID2, { state: "confirmed" })).status).toBe(200);
    const res = await verify(ID2, { state: "cleared", reason: "removed" });
    expect(res.status).toBe(200);
    expect((await res.json()).state).toBe("cleared");
    const row = getDb().prepare("select state, cleared_reason from reports where id = ?").get(ID2);
    expect(row).toEqual({ state: "cleared", cleared_reason: "removed" });
  });

  it("422 when the report kind does not fit the event", async () => {
    await report(SOS);
    await report(HAZARD);
    expect((await verify(ID2, { state: "acknowledged" })).status).toBe(422); // hazard cannot be acknowledged
    expect((await verify(ID1, { state: "confirmed" })).status).toBe(422); // SOS cannot be confirmed
    expect((await verify(ID1, { state: "cleared", reason: "x" })).status).toBe(422); // SOS cannot be cleared
    expect((await (await status(ID1)).json()).state).toBe("received");
    expect((await (await status(ID2)).json()).state).toBe("received");
  });

  it("a received hazard can be cleared directly (dismissed) without confirming it first", async () => {
    await report(HAZARD);
    const res = await verify(ID2, { state: "cleared", reason: "removed" });
    expect(res.status).toBe(200);
    expect((await (await status(ID2)).json()).state).toBe("cleared");
    expect((await (await hazards()).json()).hazards).toEqual([]);
  });

  it("409 for a backward move: confirm after clear", async () => {
    await report(HAZARD);
    await verify(ID2, { state: "confirmed" });
    await verify(ID2, { state: "cleared", reason: "removed" });
    const res = await verify(ID2, { state: "confirmed" });
    expect(res.status).toBe(409);
    expect((await (await status(ID2)).json()).state).toBe("cleared");
  });

  it("a repeat returns 200 and changes nothing: state_changed_at and the first reason stay", async () => {
    await report(HAZARD);
    await verify(ID2, { state: "confirmed" });
    const first = await (await verify(ID2, { state: "cleared", reason: "removed" })).json();
    await new Promise((r) => setTimeout(r, 5));
    const again = await verify(ID2, { state: "cleared", reason: "different" });
    expect(again.status).toBe(200);
    expect((await again.json()).state_changed_at).toBe(first.state_changed_at);
    expect((getDb().prepare("select cleared_reason from reports where id = ?").get(ID2) as { cleared_reason: string }).cleared_reason).toBe("removed");
  });

  it("a repeat acknowledge is 200 and keeps its time", async () => {
    await report(SOS);
    const a = await (await verify(ID1, { state: "acknowledged" })).json();
    await new Promise((r) => setTimeout(r, 5));
    const b = await (await verify(ID1, { state: "acknowledged" })).json();
    expect(b.state_changed_at).toBe(a.state_changed_at);
  });
});

describe("POST /api/verify/[id]: clear needs a one-word reason", () => {
  async function confirmedHazard() {
    await report(HAZARD);
    await verify(ID2, { state: "confirmed" });
  }

  it.each([
    ["missing", {}],
    ["empty", { reason: "" }],
    ["spaces only", { reason: "   " }],
    ["two words", { reason: "road reopened" }],
    ["a tab inside", { reason: "a\tb" }],
    ["a number", { reason: 5 }],
    ["over 40 characters", { reason: "a".repeat(41) }],
  ])("400 when the reason is %s, and nothing changes", async (_n, extra) => {
    await confirmedHazard();
    const res = await verify(ID2, { state: "cleared", ...extra });
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toContain("reason");
    expect((await (await status(ID2)).json()).state).toBe("confirmed");
  });

  it("accepts a one-word reason in Bangla, up to 40 code points", async () => {
    await confirmedHazard();
    expect((await verify(ID2, { state: "cleared", reason: "পরিষ্কার" })).status).toBe(200);
  });

  it("a non-string reason on confirm is still rejected, but a missing one is fine", async () => {
    await report(HAZARD);
    expect((await verify(ID2, { state: "confirmed", reason: 5 })).status).toBe(400);
    expect((await verify(ID2, { state: "confirmed" })).status).toBe(200);
  });
});
