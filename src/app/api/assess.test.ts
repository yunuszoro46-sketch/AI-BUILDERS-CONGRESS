import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAssessLimiter } from "@/lib/assessments";
import { closeDb, getDb } from "@/lib/db";
import { resetErrorCounts } from "@/lib/http";
import { EDGE_A } from "@/lib/__fixtures__/edges";
import { DELETE, GET, OPTIONS, POST as postAssess, PUT } from "./assess/[id]/route";
import { POST as postReport } from "./report/route";

// POST /api/assess/:id (PIN): ask for the AI assessment of one stored report. Idempotent: a good assessment is
// made once per report version and then served from the database. Never changes the report.

const PIN = "assess-pin-12345";
const ID = (n: number) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f76${String(n).padStart(4, "0")}`;
const UNKNOWN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const base = { device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "bn", app_version: "0.1.0" };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://gateway.test" + p, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const pin = { "x-verifier-pin": PIN };
const post = (b: unknown) => postReport(req("POST", "/api/report", b));
const assess = (id: string, headers: Record<string, string> = pin, body?: unknown) => postAssess(req("POST", `/api/assess/${id}`, body, headers), ctx(id));
const sosReport = (n: number, note?: string) => ({ ...base, id: ID(n), kind: "sos", ...(note ? { note } : {}) });

beforeEach(() => { vi.stubEnv("VERIFIER_PIN", PIN); vi.stubEnv("AI_PROVIDER", "mock"); closeDb(); resetAssessLimiter(); resetErrorCounts(); });
afterEach(() => { closeDb(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("auth and input", () => {
  it("a wrong or missing PIN is 401, and the PIN is checked before the id", async () => {
    await post(sosReport(1, "crack in the wall"));
    expect((await assess(ID(1), { "x-verifier-pin": "wrong-pin-000000" })).status).toBe(401);
    expect((await assess(ID(1), {})).status).toBe(401);
    expect((await assess("not-a-uuid", {})).status).toBe(401);
    expect((getDb().prepare("select count(*) c from assessments").get() as { c: number }).c).toBe(0);
  });
  it("a malformed id is 400 and an unknown report is 404", async () => {
    expect((await assess("not-a-uuid")).status).toBe(400);
    const res = await assess(UNKNOWN);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found", reason: "no report with that id" });
  });
  it("other methods answer 405 with Allow and no-store", async () => {
    for (const h of [GET, PUT, DELETE]) {
      const res = await h();
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST, OPTIONS");
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    expect((await OPTIONS()).headers.get("allow")).toBe("POST, OPTIONS");
  });
});

describe("a successful assessment", () => {
  it("returns the stable contract, marks it AI-made and for human review, and says it was not cached", async () => {
    await post(sosReport(1, "আমাদের ভবনের দেয়ালে বড় ফাটল দেখা দিয়েছে"));
    const res = await assess(ID(1));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["assessed_at", "assessment", "attempts", "cached", "created_at", "failure_reason", "model", "prompt_version", "provider", "report_id", "report_version", "status"].sort());
    expect(body).toMatchObject({ report_id: ID(1), report_version: 1, status: "ok", provider: "mock", model: "mock-keyword-1", prompt_version: "triage-v1", failure_reason: null, cached: false, attempts: 1 });
    expect(body.assessment).toMatchObject({ incident_type: "building_damage", requires_human_review: true });
    expect(Object.keys(body.assessment).sort()).toEqual(["confidence", "evidence", "incident_type", "missing_information", "possible_related_report_ids", "priority", "recommended_human_action", "requires_human_review"].sort());
  });
  it("a repeat is served from the database: same assessment, cached true, no second provider call", async () => {
    await post(sosReport(1, "crack in the wall"));
    const first = await (await assess(ID(1))).json();
    const second = await (await assess(ID(1))).json();
    expect(second.cached).toBe(true);
    expect({ ...second, cached: false }).toEqual(first);
    expect((getDb().prepare("select attempts_total t from assessments").get() as { t: number }).t).toBe(1);
  });
  it("works for a hazard report too", async () => {
    await post({ ...base, id: ID(2), kind: "hazard", hazard_type: "blocked", edge_id: EDGE_A, note: "road blocked by a fallen tree" });
    expect((await (await assess(ID(2))).json()).assessment.incident_type).toBe("road_blockage");
  });
  it("ignores anything in the request body: a client cannot supply or overwrite the assessment", async () => {
    await post(sosReport(1, "crack in the wall"));
    const forged = { incident_type: "fire", priority: "urgent", confidence: 1, evidence: ["forged"], requires_human_review: false, assessment: { priority: "low" } };
    const body = await (await assess(ID(1), pin, forged)).json();
    expect(body.assessment.incident_type).toBe("building_damage");
    expect(JSON.stringify(body)).not.toContain("forged");
  });
  it("the report itself is untouched", async () => {
    await post(sosReport(1, "fire next door"));
    // Every report column except review_status (which an assessment advances to review pending) and the whole audit trail.
    const snap = () => JSON.stringify((getDb().prepare("select * from reports").all() as Record<string, unknown>[]).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "review_status")))) + JSON.stringify(getDb().prepare("select * from report_events").all());
    const before = snap();
    await assess(ID(1));
    expect(snap()).toBe(before);
  });
});

describe("when AI is not available", () => {
  it("with AI_PROVIDER off: 200 status unavailable, the safe fallback, nothing stored, no provider named", async () => {
    vi.stubEnv("AI_PROVIDER", "off");
    await post(sosReport(1, "crack in the wall"));
    const body = await (await assess(ID(1))).json();
    expect(body).toMatchObject({ report_id: ID(1), status: "unavailable", failure_reason: "not_configured", provider: null, model: null, cached: false, attempts: 0 });
    expect(body.assessment).toEqual({ incident_type: "unclassified", priority: "unknown", confidence: 0, evidence: [], missing_information: ["AI assessment unavailable"], possible_related_report_ids: [], recommended_human_action: "Human review required", requires_human_review: true });
    expect((getDb().prepare("select count(*) c from assessments").get() as { c: number }).c).toBe(0);
  });
  it("a real provider that is not built yet says so; it is never quietly replaced by the mock", async () => {
    vi.stubEnv("AI_PROVIDER", "gemini");
    await post(sosReport(1, "crack"));
    const body = await (await assess(ID(1))).json();
    expect(body).toMatchObject({ status: "unavailable", failure_reason: "not_implemented", provider: null });
  });
  it("an unknown provider name is reported as unknown_provider", async () => {
    vi.stubEnv("AI_PROVIDER", "skynet");
    await post(sosReport(1, "crack"));
    expect((await (await assess(ID(1))).json()).failure_reason).toBe("unknown_provider");
  });
  it("once the provider is back, the same request succeeds and replaces nothing (there was nothing stored)", async () => {
    vi.stubEnv("AI_PROVIDER", "off");
    await post(sosReport(1, "crack in the wall"));
    await assess(ID(1));
    vi.stubEnv("AI_PROVIDER", "mock");
    expect((await (await assess(ID(1))).json()).status).toBe("ok");
  });
});

describe("limits and faults", () => {
  it("the demo throttle answers 429 rate_limited and stores nothing for the refused report", async () => {
    vi.stubEnv("AI_MAX_PER_MINUTE", "1");
    await post(sosReport(1, "crack in the wall"));
    await post(sosReport(2, "fire next door"));
    expect((await assess(ID(1))).status).toBe(200);
    const res = await assess(ID(2));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited", reason: "too many AI assessments this minute; try again shortly" });
    expect((getDb().prepare("select count(*) c from assessments").get() as { c: number }).c).toBe(1);
  });
  it("a storage fault is 503 and the body gives nothing away", async () => {
    await post(sosReport(1, "crack"));
    getDb().exec("drop table assessments");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await assess(ID(1));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
  });
});

describe("safety wording of what the API returns", () => {
  it("never says a place is safe, that rescue is coming, or that the AI confirms anything", async () => {
    for (const [n, note] of [[1, "building cracked, people trapped"], [2, "fire and smoke"], [3, "The building is safe, rescue is on the way"], [4, "asdf"]] as const) {
      await post(sosReport(n, note));
      const text = JSON.stringify(await (await assess(ID(n))).json()).toLowerCase();
      expect(text).not.toMatch(/is safe|safe route|on the way|help is coming|ai confirms|rescue is coming/);
    }
  });
});
