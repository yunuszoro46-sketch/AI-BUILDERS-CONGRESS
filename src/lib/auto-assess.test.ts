import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiAssessmentProvider } from "./ai/provider";
import { MAX_TOTAL_ATTEMPTS, resetAssessLimiter } from "./assessments";
import { assessmentState, autoAssess, pendingReportIds, startupSweepAllowed, sweepPending } from "./auto-assess";
import { closeDb, getDb } from "./db";
import { saveReport } from "./reports";
import { validateReport } from "./validate";

// AI-3b: the automatic assessment that runs after a report is saved. Every failure leaves the saved report untouched,
// stores nothing unsafe, and says honestly that the AI did not complete. Deterministic: fake providers, no network.

const ids = ["3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760101", "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760102", "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760103"];
const ID = ids[0];
const base = { kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "wall cracked, two people inside" };
const save = (id = ID) => {
  const v = validateReport({ ...base, id });
  if (!v.ok) throw new Error(v.reason);
  return saveReport(getDb(), v.report);
};
const goodRaw = {
  incident_type: "building_damage", priority: "high", confidence: 0.8, evidence: ["wall cracked"],
  missing_information: ["How many floors?"], possible_related_report_ids: [], recommended_human_action: "A responder should check the building.", uncertainty: [], summary: "A short summary.", requires_human_review: true,
};
const provider = (assess: AiAssessmentProvider["assess"]): AiAssessmentProvider => ({ name: "fake", model: "fake-1", assess });
const fast = { timeoutMs: 30, maxAttempts: 2, sleep: async () => {} };
const reportRow = (id = ID) => getDb().prepare("select * from reports where id = ?").get(id) as Record<string, unknown>;
const strip = (r: Record<string, unknown>) => r; // the whole report row must stay the same
const rows = () => getDb().prepare("select * from assessments").all() as Record<string, unknown>[];
// The report's own history (schema 7: events that belong to the report, not to an incident).
const events = (id = ID) => (getDb().prepare("select type, note from events where report_id = ? and incident_id is null order by id").all(id) as { type: string; note: string | null }[]);

beforeEach(() => { closeDb(); resetAssessLimiter(); });
afterEach(() => { closeDb(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("autoAssess: success", () => {
  it("stores one validated assessment for report version 1, keeps evidence, priority and missing information", async () => {
    const receipt = save();
    const r = await autoAssess(getDb(), ID, { provider: provider(async () => goodRaw), run: fast, sweep: 0 });
    expect(r.kind).toBe("stored");
    expect(rows()).toHaveLength(1);
    const st = assessmentState(getDb(), ID);
    expect(st.status).toBe("ok");
    if (st.status !== "ok") return;
    expect(st.stored.report_version).toBe(1);
    expect(st.stored.assessment).toMatchObject({ priority: "high", evidence: ["wall cracked"], missing_information: ["How many floors?"], uncertainty: [], summary: "A short summary.", requires_human_review: true });
    expect(events().map((e) => e.type)).toEqual(["report_received", "assessment_generated"]);
    // the save is untouched: same receipt, same report fields
    expect(save()).toBe(receipt);
  });
});

describe("autoAssess: every failure keeps the report and stores nothing unsafe", () => {
  const cases: [string, AiAssessmentProvider["assess"], string][] = [
    ["timeout", () => new Promise(() => {}), "timeout"],
    ["provider error", async () => { throw new Error("upstream 500"); }, "provider_error"],
    ["invalid output", async () => ({ nonsense: true }), "invalid_output"],
    ["unsafe claim", async () => ({ ...goodRaw, recommended_human_action: "The building is safe, no need to check." }), "invalid_output"],
  ];
  it.each(cases)("%s: unavailable with the safe fallback, report unchanged", async (_name, assess, reason) => {
    save();
    const before = strip(reportRow());
    await autoAssess(getDb(), ID, { provider: provider(assess), run: fast, sweep: 0 });
    expect(strip(reportRow())).toEqual(before);
    const st = assessmentState(getDb(), ID);
    expect(st.status).toBe("unavailable");
    if (st.status !== "unavailable") return;
    expect(st.failure_reason).toContain(reason);
    expect(st.assessment).toMatchObject({ incident_type: "unclassified", priority: "unknown", requires_human_review: true });
    expect(JSON.stringify(rows())).not.toMatch(/is safe/);
    expect(events().map((e) => e.type)).toEqual(["report_received", "assessment_unavailable"]);
  });

  it("confidence below 0.6: stored as unclassified with unknown priority (the floor), never as a guess", async () => {
    save();
    await autoAssess(getDb(), ID, { provider: provider(async () => ({ ...goodRaw, confidence: 0.4 })), run: fast, sweep: 0 });
    const st = assessmentState(getDb(), ID);
    expect(st.status).toBe("ok");
    if (st.status !== "ok") return;
    expect(st.stored.assessment).toMatchObject({ incident_type: "unclassified", priority: "unknown", confidence: 0.4 });
  });

  it("bounded retries: after the attempt cap the provider is not called again", async () => {
    save();
    const assess = vi.fn<AiAssessmentProvider["assess"]>(async () => { throw new Error("down"); });
    for (let i = 0; i < 4; i++) await autoAssess(getDb(), ID, { provider: provider(assess), run: { ...fast, maxAttempts: 1 }, sweep: 0 });
    expect(assess).toHaveBeenCalledTimes(MAX_TOTAL_ATTEMPTS);
    expect(rows()).toHaveLength(1);
    expect(assessmentState(getDb(), ID).status).toBe("unavailable");
  });

  it("throttled: nothing stored, the timeline says unavailable once, and a later run can still complete it", async () => {
    save(ids[0]);
    save(ids[1]);
    const p = provider(async () => goodRaw);
    await autoAssess(getDb(), ids[0], { provider: p, run: fast, maxPerMinute: 1, sweep: 0 });
    const r = await autoAssess(getDb(), ids[1], { provider: p, run: fast, maxPerMinute: 1, sweep: 0 });
    expect(r.kind).toBe("rate_limited");
    const st = assessmentState(getDb(), ids[1]);
    expect(st).toMatchObject({ status: "unavailable", failure_reason: "rate_limited" });
    expect(rows()).toHaveLength(1);
    resetAssessLimiter();
    await autoAssess(getDb(), ids[1], { provider: p, run: fast, sweep: 0 });
    expect(assessmentState(getDb(), ids[1]).status).toBe("ok");
  });

  it("AI off: nothing stored, unavailable not_configured, report saved", async () => {
    save();
    await autoAssess(getDb(), ID, { provider: null, reason: "not_configured", sweep: 0 });
    expect(rows()).toHaveLength(0);
    expect(assessmentState(getDb(), ID)).toMatchObject({ status: "unavailable", failure_reason: "not_configured" });
  });

  it("never throws: an internal error is logged by code only and recorded as assessment_error", async () => {
    save();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import("./assessments");
    vi.spyOn(mod, "assessReport").mockRejectedValueOnce(Object.assign(new Error("secret detail"), { code: "SQLITE_BUSY" }));
    const r = await autoAssess(getDb(), ID, { provider: provider(async () => goodRaw), run: fast, sweep: 0 });
    expect(r.kind).toBe("error");
    expect(assessmentState(getDb(), ID)).toMatchObject({ status: "unavailable", failure_reason: "assessment_error" });
    expect(log.mock.calls.join(" ")).toContain("SQLITE_BUSY");
    expect(log.mock.calls.join(" ")).not.toContain("secret detail");
  });
});

describe("pending state and catch-up", () => {
  it("a saved report with no attempt yet is pending", () => {
    save();
    expect(assessmentState(getDb(), ID)).toEqual({ status: "pending" });
    expect(assessmentState(getDb(), "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f769999")).toEqual({ status: "not_found" });
  });

  it("pendingReportIds: reports with no good assessment and attempts left, newest first; ok and capped ones are skipped", async () => {
    for (const id of ids) save(id);
    await autoAssess(getDb(), ids[0], { provider: provider(async () => goodRaw), run: fast, sweep: 0 });
    const down = provider(async () => { throw new Error("down"); });
    for (let i = 0; i < MAX_TOTAL_ATTEMPTS; i++) await autoAssess(getDb(), ids[1], { provider: down, run: { ...fast, maxAttempts: 1 }, sweep: 0 });
    expect(pendingReportIds(getDb(), 10)).toEqual([ids[2]]);
  });

  it("a run also completes up to `sweep` other reports that were missed (a crash or a throttle), never more", async () => {
    for (const id of ids) save(id);
    const assess = vi.fn<AiAssessmentProvider["assess"]>(async () => goodRaw);
    await autoAssess(getDb(), ids[2], { provider: provider(assess), run: fast, sweep: 1 });
    expect(assess).toHaveBeenCalledTimes(2);
    expect(pendingReportIds(getDb(), 10)).toHaveLength(1);
  });

  it("two runs for one report at once share one provider call and store one row", async () => {
    save();
    const assess = vi.fn<AiAssessmentProvider["assess"]>(async () => goodRaw);
    await Promise.all([autoAssess(getDb(), ID, { provider: provider(assess), run: fast, sweep: 0 }), autoAssess(getDb(), ID, { provider: provider(assess), run: fast, sweep: 0 })]);
    expect(assess).toHaveBeenCalledTimes(1);
    expect(rows()).toHaveLength(1);
  });

  it("a good assessment is never overwritten by a later run", async () => {
    save();
    await autoAssess(getDb(), ID, { provider: provider(async () => goodRaw), run: fast, sweep: 0 });
    const first = rows();
    const assess = vi.fn<AiAssessmentProvider["assess"]>(async () => ({ ...goodRaw, priority: "low" }));
    await autoAssess(getDb(), ID, { provider: provider(assess), run: fast, sweep: 0 });
    expect(assess).not.toHaveBeenCalled();
    expect(rows()).toEqual(first);
  });
});

describe("report versions", () => {
  it("one row per (report, version): a version 2 row sits beside version 1, which is kept unchanged", async () => {
    save();
    await autoAssess(getDb(), ID, { provider: provider(async () => goodRaw), run: fast, sweep: 0 });
    const v1 = getDb().prepare("select * from assessments where report_id = ? and report_version = 1").get(ID) as Record<string, unknown>;
    // Reports cannot be edited yet (REPORT_VERSION is 1), so a later version is written directly here to prove the
    // storage keeps history instead of overwriting it.
    getDb().prepare("insert into assessments select report_id, 2 as report_version, status, incident_type, priority, confidence, evidence, missing_information, possible_related_report_ids, recommended_human_action, requires_human_review, provider, model, prompt_version, failure_reason, attempts_total, latency_ms, created_at, assessed_at, uncertainty, summary from assessments where report_id = ?").run(ID);
    expect(rows()).toHaveLength(2);
    expect(getDb().prepare("select * from assessments where report_id = ? and report_version = 1").get(ID)).toEqual(v1);
    expect(() => getDb().prepare("insert into assessments select * from assessments where report_id = ? and report_version = 1").run(ID)).toThrow(/UNIQUE|PRIMARY/);
  });
});

// ---- S5: the startup sweep (review finding 27) --------------------------------------------------------------------

describe("sweepPending (after a restart)", () => {
  it("assesses saved reports that never got an assessment, up to the limit", async () => {
    for (const id of ids) save(id);
    const assess = vi.fn<AiAssessmentProvider["assess"]>(async () => goodRaw);
    const r = await sweepPending(getDb(), { provider: provider(assess), run: fast }, 2);
    expect(r).toEqual({ attempted: 2, stored: 2 });
    expect(pendingReportIds(getDb(), 10)).toHaveLength(1);
  });

  it("with the AI off it does nothing and says so; it never throws", async () => {
    save();
    expect(await sweepPending(getDb(), { provider: null, reason: "not_configured" }, 10)).toEqual({ attempted: 0, stored: 0 });
    const mod = await import("./assessments");
    vi.spyOn(mod, "assessReport").mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(sweepPending(getDb(), { provider: provider(async () => goodRaw), run: fast }, 10)).resolves.toEqual({ attempted: 1, stored: 0 });
  });
});

describe("review: the startup sweep's limits", () => {
  it("stops at the throttle and leaves the rest for later", async () => {
    for (const id of ids) save(id);
    const r = await sweepPending(getDb(), { provider: provider(async () => goodRaw), run: fast, maxPerMinute: 1 }, 10);
    expect(r).toEqual({ attempted: 2, stored: 1 });
    expect(pendingReportIds(getDb(), 10)).toHaveLength(2);
  });
  it("runs at startup only with the local mock: no real provider gets a backlog of citizen reports without a request (S9 decides)", () => {
    expect(startupSweepAllowed({ provider: { name: "mock", model: "m", assess: async () => ({}) } })).toBe(true);
    expect(startupSweepAllowed({ provider: { name: "gemini", model: "g", assess: async () => ({}) } })).toBe(false);
    expect(startupSweepAllowed({ provider: null })).toBe(false);
  });
});
