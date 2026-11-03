import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "./db";
import { appendEvent, getReviewStatus, listEvents, REVIEW_STATUSES, ReviewError } from "./review";
import { saveReport } from "./reports";
import { assessReport, resetAssessLimiter } from "./assessments";
import { createMockProvider } from "./ai/mock";
import { listIncidents } from "./incidents";
import type { Report } from "./validate";

// T1: review state and the append-only incident timeline (schema 6). The timeline is the audit trail of what happened to
// a report after it arrived; it is never edited and never replaces the AI assessment or the original report.

const ID = (n: number) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f76${String(n).padStart(4, "0")}`;
const base: Omit<Report, "id"> = { kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0" };
const put = (n: number, extra: Partial<Report> = {}) => saveReport(getDb(), { ...base, id: ID(n), ...extra });
const types = (id: string) => listEvents(getDb(), id).map((e) => e.type);

beforeEach(() => { closeDb(); resetAssessLimiter(); });
afterEach(() => closeDb());

describe("schema 6", () => {
  it("a fresh database has the timeline table and a review status that starts at submitted", () => {
    const db = getDb();
    expect(db.pragma("user_version", { simple: true })).toBe(6);
    put(1);
    expect(getReviewStatus(db, ID(1))).toBe("submitted");
    expect(REVIEW_STATUSES).toEqual(["submitted", "assessment_generated", "review_pending", "human_reviewed", "action_noted", "closed"]);
  });
  it("the timeline is append-only: an update or a delete is refused by the database itself", () => {
    const db = getDb();
    put(1);
    expect(() => db.prepare("update incident_events set note = 'x' where incident_id = ?").run(ID(1))).toThrow(/append-only/);
    expect(() => db.prepare("delete from incident_events where incident_id = ?").run(ID(1))).toThrow(/append-only/);
    expect(listEvents(db, ID(1))).toHaveLength(1);
  });
  it("an event must name a real report and a known type", () => {
    const db = getDb();
    expect(() => appendEvent(db, { incident_id: ID(9), type: "submitted", actor: "system" })).toThrow();
    put(1);
    expect(() => db.prepare("insert into incident_events (incident_id, type, actor, created_at) values (?, 'made_up', 'x', 'now')").run(ID(1))).toThrow();
  });
});

describe("what the system records on its own", () => {
  it("saving a report appends one submitted event (and a repeat of the same report adds nothing)", () => {
    const receipt = put(1, { note: "crack in the wall" });
    expect(types(ID(1))).toEqual(["submitted"]);
    const e = listEvents(getDb(), ID(1))[0];
    expect(e).toMatchObject({ actor: "system", type: "submitted" });
    expect(put(1, { note: "something else" })).toBe(receipt);
    expect(types(ID(1))).toEqual(["submitted"]);
  });
  it("a stored AI assessment appends assessment_generated then review_pending and moves the status to review pending", async () => {
    put(1, { note: "building collapsed, people trapped under the rubble" });
    await assessReport(getDb(), ID(1), { provider: createMockProvider() });
    expect(types(ID(1))).toEqual(["submitted", "assessment_generated", "review_pending"]);
    expect(getReviewStatus(getDb(), ID(1))).toBe("review_pending");
  });
  it("an unavailable assessment is recorded as such, and a human is still asked to review", async () => {
    put(1, { note: "crack" });
    const failing = { name: "mock", model: "m", assess: async () => { throw new Error("boom"); } };
    await assessReport(getDb(), ID(1), { provider: failing, run: { maxAttempts: 1, sleep: async () => {} } });
    const t = types(ID(1));
    expect(t).toEqual(["submitted", "assessment_unavailable", "review_pending"]);
    expect(listEvents(getDb(), ID(1))[1].note).toMatch(/provider|unavailable|error|failed/i);
    expect(getReviewStatus(getDb(), ID(1))).toBe("review_pending");
  });
  it("a later successful retry adds assessment_generated but never moves the status backwards", async () => {
    put(1, { note: "building collapsed, people trapped under the rubble" });
    const failing = { name: "mock", model: "m", assess: async () => { throw new Error("boom"); } };
    await assessReport(getDb(), ID(1), { provider: failing, run: { maxAttempts: 1, sleep: async () => {} } });
    appendEvent(getDb(), { incident_id: ID(1), type: "human_reviewed", actor: "Rafi" });
    await assessReport(getDb(), ID(1), { provider: createMockProvider() });
    expect(types(ID(1))).toEqual(["submitted", "assessment_unavailable", "review_pending", "human_reviewed", "assessment_generated"]);
    expect(getReviewStatus(getDb(), ID(1))).toBe("human_reviewed");
  });
  it("the stored assessment row is untouched by timeline events", async () => {
    put(1, { note: "fire on the third floor" });
    await assessReport(getDb(), ID(1), { provider: createMockProvider() });
    const before = JSON.stringify(getDb().prepare("select * from assessments").all());
    appendEvent(getDb(), { incident_id: ID(1), type: "human_reviewed", actor: "Rafi" });
    appendEvent(getDb(), { incident_id: ID(1), type: "note_added", actor: "Rafi", note: "called the reporter" });
    expect(JSON.stringify(getDb().prepare("select * from assessments").all())).toBe(before);
  });
});

describe("transitions (validated here; the coordinator API in T2 uses the same rules)", () => {
  beforeEach(() => { put(1); appendEvent(getDb(), { incident_id: ID(1), type: "review_pending", actor: "system" }); });
  const ev = (type: Parameters<typeof appendEvent>[1]["type"], note?: string) => appendEvent(getDb(), { incident_id: ID(1), type, actor: "Rafi", note });
  it("the forward path is review pending, human reviewed, action noted, closed", () => {
    ev("human_reviewed");
    expect(getReviewStatus(getDb(), ID(1))).toBe("human_reviewed");
    ev("action_noted", "send a field team to verify");
    expect(getReviewStatus(getDb(), ID(1))).toBe("action_noted");
    ev("closed", "duplicate of another report");
    expect(getReviewStatus(getDb(), ID(1))).toBe("closed");
  });
  it("a note can be added at any time before closing and never changes the status", () => {
    ev("note_added", "first call went to voicemail");
    expect(getReviewStatus(getDb(), ID(1))).toBe("review_pending");
    ev("human_reviewed");
    ev("note_added", "second call connected");
    expect(getReviewStatus(getDb(), ID(1))).toBe("human_reviewed");
  });
  it.each(["action_noted", "closed"] as const)("%s is refused from review pending and nothing is written", (type) => {
    const before = listEvents(getDb(), ID(1)).length;
    expect(() => ev(type, "x")).toThrow(ReviewError);
    expect(listEvents(getDb(), ID(1))).toHaveLength(before);
    expect(getReviewStatus(getDb(), ID(1))).toBe("review_pending");
  });
  it("human_reviewed twice, anything after closed, and going backwards are refused", () => {
    ev("human_reviewed");
    expect(() => ev("human_reviewed")).toThrow(ReviewError);
    expect(() => ev("review_pending")).not.toThrow(); // the system re-statement is a no-op, never a regression
    expect(getReviewStatus(getDb(), ID(1))).toBe("human_reviewed");
    ev("closed", "done");
    for (const t of ["note_added", "action_noted", "human_reviewed", "closed"] as const) expect(() => ev(t, "x")).toThrow(ReviewError);
    expect(getReviewStatus(getDb(), ID(1))).toBe("closed");
  });
  it("a note or action needs words, and a note is capped", () => {
    expect(() => ev("note_added", "")).toThrow(ReviewError);
    ev("human_reviewed");
    expect(() => ev("action_noted")).toThrow(ReviewError);
    expect(() => ev("note_added", "x".repeat(1001))).toThrow(ReviewError);
  });
  it("an event and its status change are one transaction: if the event insert fails the status is unchanged", () => {
    const db = getDb();
    db.exec("create trigger boom before insert on incident_events when new.type = 'human_reviewed' begin select raise(abort, 'boom'); end");
    expect(() => ev("human_reviewed")).toThrow(/boom/);
    expect(getReviewStatus(db, ID(1))).toBe("review_pending");
  });
});

describe("the responder feed carries the review status", () => {
  it("listIncidents includes review_status", () => {
    put(1);
    expect(listIncidents(getDb())[0]).toMatchObject({ id: ID(1), review_status: "submitted" });
  });
});
