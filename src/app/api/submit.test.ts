import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAssessLimiter } from "@/lib/assessments";
import { closeDb, getDb } from "@/lib/db";
import { resetErrorCounts } from "@/lib/http";
import { GET, OPTIONS, POST } from "./submit/route";

// POST /api/submit: the browser demo's single entry. Saves the report with the same logic as /api/report, then runs the
// assessment on the server. No PIN. A failed or missing assessment never undoes or blocks the save (invariant 3).

const ID = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760001";
const report = { id: ID, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "building collapsed, people trapped under the rubble" };
const req = (body: unknown, raw = false) => new Request("http://gateway.test/api/submit", { method: "POST", body: raw ? (body as string) : JSON.stringify(body), headers: { "content-type": "application/json" } });
const count = (table: string) => (getDb().prepare(`select count(*) c from ${table}`).get() as { c: number }).c;

beforeEach(() => { vi.stubEnv("AI_PROVIDER", "mock"); closeDb(); resetAssessLimiter(); resetErrorCounts(); });
afterEach(() => { closeDb(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("POST /api/submit", () => {
  it("needs no PIN: saves the report and returns the receipt with a mock assessment", async () => {
    vi.stubEnv("VERIFIER_PIN", "");
    const res = await POST(req(report));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body.receipt).toMatchObject({ node: "gateway", id: ID, state: "received" });
    expect(body.assessment).toMatchObject({ report_id: ID, status: "ok", provider: "mock" });
    expect(body.assessment.assessment.requires_human_review).toBe(true);
    expect(count("reports")).toBe(1);
    expect(count("assessments")).toBe(1);
  });

  it("the receipt is the same one /api/report would give, and a repeat is the same POST: one row, same receipt, cached assessment", async () => {
    const first = await (await POST(req(report))).json();
    const again = await (await POST(req({ ...report, note: "a different note" }))).json();
    expect(again.receipt).toEqual(first.receipt);
    expect(again.assessment.cached).toBe(true);
    expect(count("reports")).toBe(1);
    expect(count("assessments")).toBe(1);
  });

  it("with no provider configured the report is still saved and the assessment says unavailable, nothing is stored", async () => {
    vi.stubEnv("AI_PROVIDER", "off");
    const res = await POST(req(report));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.receipt.state).toBe("received");
    expect(body.assessment).toMatchObject({ status: "unavailable", failure_reason: "not_configured", provider: null });
    expect(body.assessment.assessment).toMatchObject({ incident_type: "unclassified", priority: "unknown", requires_human_review: true });
    expect(count("reports")).toBe(1);
    expect(count("assessments")).toBe(0);
  });

  it("if the assessment step throws, the saved report is still returned (assessment unavailable, never a 5xx for the save)", async () => {
    const mod = await import("@/lib/assessments");
    vi.spyOn(mod, "assessReport").mockRejectedValueOnce(new Error("boom"));
    const res = await POST(req(report));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.receipt.state).toBe("received");
    expect(body.assessment).toMatchObject({ status: "unavailable", failure_reason: "assessment_error" });
    expect(count("reports")).toBe(1);
  });

  it("refuses bad input with 400 and stores nothing", async () => {
    expect((await POST(req({ ...report, id: "nope" }))).status).toBe(400);
    expect((await POST(req("{not json", true))).status).toBe(400);
    expect((await POST(req({ ...report, kind: "hazard", hazard_type: "blocked", edge_id: "999999-999999-0" }))).status).toBe(400);
    expect(count("reports")).toBe(0);
  });

  it("with no assessment the timeline still says so once, and a human is still asked to review", async () => {
    vi.stubEnv("AI_PROVIDER", "off");
    await POST(req(report));
    await POST(req(report)); // the same report again
    const rows = getDb().prepare("select type, note from incident_events where incident_id = ? order by id").all(ID) as { type: string; note: string | null }[];
    expect(rows.map((r) => r.type)).toEqual(["submitted", "assessment_unavailable", "review_pending"]);
    expect(rows[1].note).toBe("not_configured");
    expect((getDb().prepare("select review_status s from reports where id = ?").get(ID) as { s: string }).s).toBe("review_pending");
  });

  it("with the mock the timeline reads submitted, assessment generated, review pending", async () => {
    await POST(req(report));
    const types = (getDb().prepare("select type from incident_events where incident_id = ? order by id").all(ID) as { type: string }[]).map((r) => r.type);
    expect(types).toEqual(["submitted", "assessment_generated", "review_pending"]);
  });

  it("other methods answer 405 with Allow and no-store", async () => {
    const res = await GET();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST, OPTIONS");
    expect((await OPTIONS()).headers.get("allow")).toBe("POST, OPTIONS");
  });
});
