import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAFE_FALLBACK, type AssessmentInput } from "./assessment";
import { createMockProvider } from "./ai/mock";
import { ProviderError, type AiAssessmentProvider } from "./ai/provider";
import { assessReport, buildInput, getAssessment, MAX_TOTAL_ATTEMPTS, resetAssessLimiter } from "./assessments";
import { closeDb, getDb, SCHEMA_VERSION } from "./db";
import { saveReport } from "./reports";
import { EDGE_A } from "./__fixtures__/edges";

// Task 3: assessments are stored beside a report, never inside it. The raw report is immutable; an assessment is a
// suggestion with its own provenance, made once per report version and reused until the report changes.

const ID = (n: number) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f75${String(n).padStart(4, "0")}`;
const base = { device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0" };
const sos = (n: number, extra: object = {}) => ({ ...base, id: ID(n), kind: "sos", lat: 23.7691, lon: 90.3668, ...extra }) as never;
const hazard = (n: number, extra: object = {}) => ({ ...base, id: ID(n), kind: "hazard", hazard_type: "blocked", edge_id: EDGE_A, lat: 23.7691, lon: 90.3668, ...extra }) as never;
const NOW = new Date("2026-11-03T10:30:00.000Z");
const clock = { now: () => NOW };
const fastRun = { timeoutMs: 100, maxAttempts: 1, sleep: async () => {} };

function counting(inner: AiAssessmentProvider = createMockProvider()) {
  const calls: AssessmentInput[] = [];
  const p: AiAssessmentProvider = { name: inner.name, model: inner.model, assess: (i, o) => { calls.push(i); return inner.assess(i, o); } };
  return { p, calls };
}
const insert = (r: never) => saveReport(getDb(), r);
// review_status is the one report column a stored assessment is allowed to advance (schema 6: submitted -> review pending);
// every other column, and the whole audit trail, must stay byte for byte the same.
const dump = (table: string) => JSON.stringify((getDb().prepare(`select * from ${table} order by rowid`).all() as Record<string, unknown>[]).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "review_status"))));

beforeEach(() => { closeDb(); resetAssessLimiter(); });
afterEach(() => { closeDb(); vi.unstubAllEnvs(); });

describe("buildInput: only what triage needs, from the stored report", () => {
  it("returns null for an unknown report", () => expect(buildInput(getDb(), ID(99), NOW)).toBeNull());
  it("carries the allow-listed fields and never the device id or profile", () => {
    insert(sos(1, { note: "Crack in the wall", situation: "trapped", people: "2-5", name: "Rahim Uddin", blood_group: "O+", age: 34 }));
    const input = buildInput(getDb(), ID(1), NOW)!;
    expect(input).toMatchObject({ report_id: ID(1), kind: "sos", lang: "en", text: "Crack in the wall", situation: "trapped", people: "2-5", lat: 23.7691, lon: 90.3668, nearby: [] });
    const text = JSON.stringify(input);
    for (const leak of ["9d1e7a52", "Rahim", "O+", "device_id", "blood_group"]) expect(text).not.toContain(leak);
  });
  it("a report with no note has text null", () => {
    insert(sos(1));
    expect(buildInput(getDb(), ID(1), NOW)!.text).toBeNull();
  });
  it("nearby reports: within 300 m, nearest first, at most five, never the report itself, summaries cut to 120", () => {
    insert(sos(1));
    for (let i = 0; i < 7; i++) insert(hazard(10 + i, { lat: 23.7691 + 0.0003 * (i + 1) / 3, note: "n".repeat(300) }));
    insert(hazard(20, { lat: 23.7691 + 0.01 })); // about 1.1 km away
    const near = buildInput(getDb(), ID(1), NOW)!.nearby;
    expect(near).toHaveLength(5);
    expect(near.map((n) => n.id)).not.toContain(ID(1));
    expect(near.map((n) => n.id)).not.toContain(ID(20));
    expect(near.map((n) => n.distance_m)).toEqual([...near.map((n) => n.distance_m)].sort((a, b) => a - b));
    expect([...near[0].summary].length).toBeLessThanOrEqual(120);
    expect(near[0].age_minutes).toBeGreaterThanOrEqual(0);
  });
});

describe("assessReport", () => {
  it("an unknown report is not_found and the provider is not called", async () => {
    const { p, calls } = counting();
    expect(await assessReport(getDb(), ID(9), { provider: p, ...clock })).toEqual({ kind: "not_found" });
    expect(calls).toHaveLength(0);
  });

  it("calls the provider once, stores the assessment with its provenance, and returns it", async () => {
    insert(sos(1, { note: "Big crack in the wall of our building" }));
    const { p, calls } = counting();
    const r = await assessReport(getDb(), ID(1), { provider: p, ...clock, run: fastRun });
    expect(calls).toHaveLength(1);
    expect(r.kind).toBe("stored");
    if (r.kind !== "stored") return;
    expect(r.cached).toBe(false);
    expect(r.stored).toMatchObject({
      report_id: ID(1), report_version: 1, status: "ok", provider: "mock", model: "mock-keyword-1", prompt_version: "triage-v1",
      failure_reason: null, attempts_total: 1, created_at: NOW.toISOString(), assessed_at: NOW.toISOString(),
    });
    expect(r.stored.assessment).toMatchObject({ incident_type: "building_damage", requires_human_review: true });
    expect(getAssessment(getDb(), ID(1))).toEqual(r.stored);
  });

  it("a saved good assessment is reused: the second call costs nothing", async () => {
    insert(sos(1, { note: "crack in wall" }));
    const { p, calls } = counting();
    const first = await assessReport(getDb(), ID(1), { provider: p, ...clock, run: fastRun });
    const second = await assessReport(getDb(), ID(1), { provider: p, ...clock, run: fastRun });
    expect(calls).toHaveLength(1);
    expect(second.kind === "stored" && second.cached).toBe(true);
    expect(second.kind === "stored" ? second.stored : null).toEqual(first.kind === "stored" ? first.stored : undefined);
  });

  it("reading an assessment never calls the provider", () => {
    insert(sos(1, { note: "crack" }));
    expect(getAssessment(getDb(), ID(1))).toBeNull();
  });

  it("never changes the report, its state, or its audit trail", async () => {
    insert(sos(1, { note: "fire next door" }));
    insert(hazard(2));
    const before = [dump("reports"), dump("report_events")];
    await assessReport(getDb(), ID(1), { provider: createMockProvider(), ...clock, run: fastRun });
    await assessReport(getDb(), ID(2), { provider: createMockProvider(), ...clock, run: fastRun });
    expect([dump("reports"), dump("report_events")]).toEqual(before);
  });

  it("a Bangla note is stored and read back intact", async () => {
    insert(sos(1, { lang: "bn", note: "আমাদের ভবনের দেয়ালে বড় ফাটল দেখা দিয়েছে" }));
    const r = await assessReport(getDb(), ID(1), { provider: createMockProvider(), ...clock, run: fastRun });
    expect(r.kind === "stored" && r.stored.assessment.incident_type).toBe("building_damage");
    expect(r.kind === "stored" && r.stored.assessment.evidence[0]).toContain("ফাটল");
  });

  it("stores related-report suggestions as ids only, and never merges anything", async () => {
    insert(hazard(1, { note: "big crack in the wall of a building", lat: 23.7691 }));
    insert(hazard(2, { note: "crack in the building wall", lat: 23.7692 }));
    const r = await assessReport(getDb(), ID(2), { provider: createMockProvider(), ...clock, run: fastRun });
    expect(r.kind === "stored" && r.stored.assessment.possible_related_report_ids).toEqual([ID(1)]);
    expect((getDb().prepare("select count(*) c from reports").get() as { c: number }).c).toBe(2);
  });

  it("a low-confidence answer is stored as unclassified, status ok", async () => {
    insert(sos(1, { note: "x" }));
    const weak: AiAssessmentProvider = { name: "fake", model: "f1", assess: async () => ({ incident_type: "fire", priority: "urgent", confidence: 0.2, evidence: ["smoke"], missing_information: [], possible_related_report_ids: [], recommended_human_action: "Human review required", requires_human_review: true }) };
    const r = await assessReport(getDb(), ID(1), { provider: weak, ...clock, run: fastRun });
    expect(r.kind === "stored" && r.stored.status).toBe("ok");
    expect(r.kind === "stored" && r.stored.assessment).toMatchObject({ incident_type: "unclassified", priority: "unknown" });
  });

  describe("when the AI fails", () => {
    const broken: AiAssessmentProvider = { name: "fake", model: "f1", assess: async () => { throw new ProviderError("unavailable", "boom sk-SECRET"); } };
    it("stores the safe fallback with the failure code, and shows no provider text", async () => {
      insert(sos(1, { note: "crack" }));
      const r = await assessReport(getDb(), ID(1), { provider: broken, ...clock, run: fastRun });
      expect(r.kind === "stored" && r.stored).toMatchObject({ status: "unavailable", failure_reason: "provider_error", attempts_total: 1 });
      expect(r.kind === "stored" && r.stored.assessment).toEqual(SAFE_FALLBACK);
      expect(JSON.stringify(r)).not.toContain("sk-SECRET");
    });
    it("an unavailable result is not reused: a later call tries again and can succeed, replacing it", async () => {
      insert(sos(1, { note: "crack in wall" }));
      await assessReport(getDb(), ID(1), { provider: broken, ...clock, run: fastRun });
      const { p, calls } = counting();
      const r = await assessReport(getDb(), ID(1), { provider: p, now: () => new Date("2026-11-03T10:45:00.000Z"), run: fastRun });
      expect(calls).toHaveLength(1);
      expect(r.kind === "stored" && r.stored).toMatchObject({ status: "ok", failure_reason: null, attempts_total: 2, created_at: NOW.toISOString(), assessed_at: "2026-11-03T10:45:00.000Z" });
      expect((getDb().prepare("select count(*) c from assessments").get() as { c: number }).c).toBe(1);
    });
    it("retrying is bounded: after the total attempt limit the provider is not called again", async () => {
      insert(sos(1, { note: "crack" }));
      const failing = counting(broken);
      for (let i = 0; i < MAX_TOTAL_ATTEMPTS; i++) await assessReport(getDb(), ID(1), { provider: failing.p, ...clock, run: fastRun });
      expect(failing.calls).toHaveLength(MAX_TOTAL_ATTEMPTS);
      const r = await assessReport(getDb(), ID(1), { provider: failing.p, ...clock, run: fastRun });
      expect(failing.calls).toHaveLength(MAX_TOTAL_ATTEMPTS);
      expect(r.kind).toBe("limit_reached");
      expect(r.kind === "limit_reached" && r.stored.status).toBe("unavailable");
    });
  });

  it("with no provider configured nothing is attempted and nothing is stored (no pretend assessment)", async () => {
    insert(sos(1, { note: "crack" }));
    expect(await assessReport(getDb(), ID(1), { provider: null, reason: "not_configured", ...clock })).toEqual({ kind: "not_configured", reason: "not_configured" });
    expect(getAssessment(getDb(), ID(1))).toBeNull();
  });

  it("a good assessment saved by another process while this one was waiting is not overwritten", async () => {
    insert(sos(1, { note: "crack in wall" }));
    const racing: AiAssessmentProvider = {
      name: "mock", model: "m2",
      assess: async (i) => {
        // Meanwhile another process finishes first and stores its own good assessment.
        getDb().prepare(`insert into assessments (report_id, report_version, status, incident_type, priority, confidence, evidence, missing_information,
          possible_related_report_ids, recommended_human_action, requires_human_review, provider, model, prompt_version, failure_reason, attempts_total, latency_ms, created_at, assessed_at)
          values (?, 1, 'ok', 'fire', 'urgent', 0.9, '["first"]', '[]', '[]', 'Human review required', 1, 'other-process', 'm1', 'triage-v1', null, 1, 1, 't1', 't1')`).run(i.report_id);
        return createMockProvider().assess(i, { signal: new AbortController().signal });
      },
    };
    const r = await assessReport(getDb(), ID(1), { provider: racing, ...clock, run: fastRun });
    expect(r.kind === "stored" && r.stored.provider).toBe("other-process"); // what is really in the database is returned
    expect(getAssessment(getDb(), ID(1))).toMatchObject({ provider: "other-process", status: "ok" });
  });

  it("five simultaneous requests for one report call the provider once", async () => {
    insert(sos(1, { note: "crack in wall" }));
    const { p, calls } = counting({ name: "mock", model: "m", assess: (i) => new Promise((r) => setTimeout(() => r(createMockProvider().assess(i, { signal: new AbortController().signal })), 20)) });
    const results = await Promise.all(Array.from({ length: 5 }, () => assessReport(getDb(), ID(1), { provider: p, ...clock, run: fastRun })));
    expect(calls).toHaveLength(1);
    expect(new Set(results.map((r) => JSON.stringify(r.kind === "stored" ? r.stored : r))).size).toBe(1);
    expect((getDb().prepare("select count(*) c from assessments").get() as { c: number }).c).toBe(1);
  });

  describe("demo throttle", () => {
    it("allows only maxPerMinute provider calls a minute, counts only real calls, and recovers", async () => {
      for (let i = 1; i <= 4; i++) insert(sos(i, { note: "crack in wall" }));
      const { p, calls } = counting();
      let t = NOW.getTime();
      const deps = { provider: p, now: () => new Date(t), run: fastRun, maxPerMinute: 2 };
      expect((await assessReport(getDb(), ID(1), deps)).kind).toBe("stored");
      expect((await assessReport(getDb(), ID(1), deps)).kind).toBe("stored"); // cached: not a call
      expect((await assessReport(getDb(), ID(2), deps)).kind).toBe("stored");
      expect((await assessReport(getDb(), ID(3), deps)).kind).toBe("rate_limited");
      expect(calls).toHaveLength(2);
      t += 61_000;
      expect((await assessReport(getDb(), ID(3), deps)).kind).toBe("stored");
    });
  });
});

describe("the assessments table", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    report_id: ID(1), report_version: 1, status: "ok", incident_type: "fire", priority: "high", confidence: 0.8, evidence: "[]", missing_information: "[]",
    possible_related_report_ids: "[]", recommended_human_action: "Human review required", requires_human_review: 1, provider: "mock", model: "m",
    prompt_version: "triage-v1", failure_reason: null, attempts_total: 1, latency_ms: 1, created_at: "t", assessed_at: "t", ...over,
  });
  const put = (o: Record<string, unknown>) => getDb().prepare(`insert into assessments (${Object.keys(o).join(",")}) values (${Object.keys(o).map((k) => "@" + k).join(",")})`).run(o);
  beforeEach(() => { insert(sos(1)); });
  it("accepts a good row", () => expect(() => put(row())).not.toThrow());
  it.each([
    ["an unknown incident type", { incident_type: "alien" }],
    ["an unknown priority", { priority: "critical" }],
    ["confidence above 1", { confidence: 1.5 }],
    ["human review switched off", { requires_human_review: 0 }],
    ["an unknown status", { status: "maybe" }],
    ["an unavailable row with no failure reason", { status: "unavailable", failure_reason: null }],
    ["a report that does not exist", { report_id: ID(77) }],
  ])("the database refuses %s", (_n, over) => {
    expect(() => put(row(over))).toThrow(/constraint/i);
  });
  it("one assessment per report version", () => {
    put(row());
    expect(() => put(row())).toThrow(/constraint|unique/i);
    expect(() => put(row({ report_version: 2 }))).not.toThrow();
  });
  it("the schema is version 6 and a version 4 file is refused untouched", () => {
    expect(SCHEMA_VERSION).toBe(6);
    expect(getDb().pragma("user_version", { simple: true })).toBe(6);
    closeDb();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-v4-"));
    const file = path.join(dir, "old.db");
    const old = new Database(file);
    old.exec("create table reports (id text primary key)");
    old.pragma("user_version = 4");
    old.close();
    const before = fs.readFileSync(file);
    vi.stubEnv("DB_PATH", file);
    expect(() => getDb()).toThrow(/schema version 4/);
    expect(Buffer.compare(before, fs.readFileSync(file))).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
