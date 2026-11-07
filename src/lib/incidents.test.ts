import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CITIZEN, SYSTEM, type Actor } from "./access";
import { closeDb, getDb } from "./db";
import type { AiAssessmentProvider } from "./ai/provider";
import { autoAssess } from "./auto-assess";
import { decideSuggestion, IncidentError, incidentOf, link, listIncidents, recordVerifiedCount, setPriority, setStatus, unlink, verify, viewIncident } from "./incidents";
import { ensureTeam, requestMission, updateMission } from "./missions";
import { applyVerify, saveReport } from "./reports";
import { validateReport } from "./validate";

// S2 (plan v7, SPEC §2): incidents. Every report opens its own incident (SystemActor, same transaction as the save).
// Only a coordinator links, unlinks, verifies, sets status or priority (N1). Nothing ever alters an original report or
// a history entry (N2). Stale requests are refused with a conflict (409), never last-write-wins.

const ORG = "Riverside Emergency Coordination (simulated)";
const COORD: Actor = { kind: "coordinator", userId: "u-coord", username: "coord.amina", organisation: ORG };
const FIELD: Actor = { kind: "field_responder", userId: "u-field", username: "field.kestrel", organisation: ORG, team: "Rescue Unit Kestrel (simulated)" };
const NOT_COORD: Actor[] = [FIELD, SYSTEM, CITIZEN];

const R = ["3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760201", "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760202", "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760203"];
const save = (id: string, note = "wall collapsed, people inside") => {
  const v = validateReport({ id, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-07T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note });
  if (!v.ok) throw new Error(v.reason);
  saveReport(getDb(), v.report);
};
const IMMUTABLE = "id, kind, device_id, created_at, received_at, lat, lon, accuracy_m, location_source, note, situation, people, lang, hazard_type, edge_id, receipt";
const snapshot = () => ({
  reports: getDb().prepare(`select ${IMMUTABLE} from reports order by id`).all(),
  events: getDb().prepare("select * from events order by id").all(),
  reportEvents: getDb().prepare("select * from report_events order by id").all(),
});
// N2: everything that existed before an operation is still there, unchanged (new rows may be added after it).
const expectPreserved = (before: ReturnType<typeof snapshot>) => {
  const after = snapshot();
  expect(after.reports).toEqual(before.reports);
  expect(after.events.slice(0, before.events.length)).toEqual(before.events);
  expect(after.reportEvents.slice(0, before.reportEvents.length)).toEqual(before.reportEvents);
};
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof IncidentError) return e.code;
    throw e;
  }
  return "ok";
};
const timelineTypes = (incidentId: string) => viewIncident(getDb(), COORD, incidentId).timeline.map((e) => e.type);

beforeEach(() => closeDb());
afterEach(() => closeDb());

describe("every report opens its own incident", () => {
  it("in the same transaction as the save; the timeline starts with the report", () => {
    save(R[0]);
    const inc = incidentOf(getDb(), R[0])!;
    expect(inc).toMatch(/^[0-9a-f-]{36}$/);
    expect(inc).not.toBe(R[0]); // incident ids are not report ids (ADR 0005)
    const v = viewIncident(getDb(), COORD, inc);
    expect(v.incident).toMatchObject({ id: inc, status: "open", priority: null, reopened: false });
    expect(v.reports.map((r) => r.id)).toEqual([R[0]]);
    expect(timelineTypes(inc)).toEqual(["report_received", "incident_opened"]);
  });
  it("saving the same report again opens nothing new", () => {
    save(R[0]);
    save(R[0]);
    expect((getDb().prepare("select count(*) c from incidents").get() as { c: number }).c).toBe(1);
  });
});

describe("link and unlink", () => {
  beforeEach(() => { save(R[0]); save(R[1]); });

  it("link moves the report; the emptied incident becomes merged and is kept; both sides record it with the coordinator's name", () => {
    const a = incidentOf(getDb(), R[0])!;
    const b = incidentOf(getDb(), R[1])!;
    const before = snapshot();
    link(getDb(), COORD, { reportId: R[1], incidentId: a, expectedFrom: b });
    expectPreserved(before);
    expect(incidentOf(getDb(), R[1])).toBe(a);
    expect(viewIncident(getDb(), COORD, a).reports.map((r) => r.id).sort()).toEqual([R[0], R[1]].sort());
    expect(viewIncident(getDb(), COORD, b).incident.status).toBe("merged");
    const tA = viewIncident(getDb(), COORD, a).timeline;
    const linkedIn = tA.find((e) => e.type === "report_linked_in")!;
    expect(linkedIn).toMatchObject({ actor_kind: "coordinator", username: "coord.amina", organisation: ORG, report_id: R[1] });
    // the linked report's own history follows it
    expect(tA.filter((e) => e.type === "report_received").map((e) => e.report_id).sort()).toEqual([R[0], R[1]].sort());
    expect(timelineTypes(b)).toContain("merged");
    expect(listIncidents(getDb(), COORD).map((i) => i.id)).toEqual([a]); // merged incidents are not in the work list
  });

  it("unlink gives the report a NEW open incident; the history of the old one is untouched", () => {
    const a = incidentOf(getDb(), R[0])!;
    link(getDb(), COORD, { reportId: R[1], incidentId: a, expectedFrom: incidentOf(getDb(), R[1])! });
    const before = snapshot();
    const fresh = unlink(getDb(), COORD, { reportId: R[1], expectedIncident: a });
    expectPreserved(before);
    expect(fresh).not.toBe(a);
    expect(incidentOf(getDb(), R[1])).toBe(fresh);
    expect(viewIncident(getDb(), COORD, fresh).incident.status).toBe("open");
    expect(timelineTypes(a)).toContain("report_linked_out");
    expect(timelineTypes(fresh)).toEqual(expect.arrayContaining(["incident_opened", "report_linked_in", "report_received"]));
  });

  it("relink after unlink works and stays consistent", () => {
    const a = incidentOf(getDb(), R[0])!;
    link(getDb(), COORD, { reportId: R[1], incidentId: a, expectedFrom: incidentOf(getDb(), R[1])! });
    const fresh = unlink(getDb(), COORD, { reportId: R[1], expectedIncident: a });
    link(getDb(), COORD, { reportId: R[1], incidentId: a, expectedFrom: fresh });
    expect(incidentOf(getDb(), R[1])).toBe(a);
    expect(viewIncident(getDb(), COORD, fresh).incident.status).toBe("merged");
  });

  it("409: stale expectation, link to the same incident, link into a merged incident, unlink the only report", () => {
    const a = incidentOf(getDb(), R[0])!;
    const b = incidentOf(getDb(), R[1])!;
    expect(code(() => link(getDb(), COORD, { reportId: R[1], incidentId: a, expectedFrom: a }))).toBe("conflict");
    expect(code(() => link(getDb(), COORD, { reportId: R[0], incidentId: a, expectedFrom: a }))).toBe("conflict");
    link(getDb(), COORD, { reportId: R[1], incidentId: a, expectedFrom: b });
    save(R[2]);
    expect(code(() => link(getDb(), COORD, { reportId: R[2], incidentId: b, expectedFrom: incidentOf(getDb(), R[2])! }))).toBe("conflict");
    expect(code(() => unlink(getDb(), COORD, { reportId: R[2], expectedIncident: incidentOf(getDb(), R[2])! }))).toBe("conflict");
    expect(code(() => unlink(getDb(), COORD, { reportId: R[1], expectedIncident: b }))).toBe("conflict");
  });

  it("404 for an unknown report or incident", () => {
    expect(code(() => link(getDb(), COORD, { reportId: R[2], incidentId: incidentOf(getDb(), R[0])!, expectedFrom: "x" }))).toBe("not_found");
    expect(code(() => link(getDb(), COORD, { reportId: R[1], incidentId: "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f769999", expectedFrom: incidentOf(getDb(), R[1])! }))).toBe("not_found");
  });
});

describe("lifecycle (SPEC §2 transition table)", () => {
  let inc: string;
  beforeEach(() => { save(R[0]); inc = incidentOf(getDb(), R[0])!; });

  it("open → verified records what and how, with name and organisation", () => {
    const before = snapshot();
    verify(getDb(), COORD, { incidentId: inc, expectedFrom: "open", what: "Collapse seen from the street", how: "Phone call with a neighbour" });
    expectPreserved(before);
    const v = viewIncident(getDb(), COORD, inc);
    expect(v.incident.status).toBe("verified");
    expect(v.timeline.at(-1)).toMatchObject({ type: "verified", username: "coord.amina", organisation: ORG, note: "Collapse seen from the street — how: Phone call with a neighbour" });
  });

  it("dismiss needs a reason; dismissed → closed; resolved only from in_response", () => {
    expect(code(() => setStatus(getDb(), COORD, { incidentId: inc, to: "dismissed", expectedFrom: "open", note: "" }))).toBe("invalid");
    setStatus(getDb(), COORD, { incidentId: inc, to: "dismissed", expectedFrom: "open", note: "Duplicate of a call already handled" });
    expect(code(() => setStatus(getDb(), COORD, { incidentId: inc, to: "resolved", expectedFrom: "dismissed", note: "x" }))).toBe("conflict");
    setStatus(getDb(), COORD, { incidentId: inc, to: "closed", expectedFrom: "dismissed", note: "" });
    expect(viewIncident(getDb(), COORD, inc).incident.status).toBe("closed");
  });

  it("illegal moves are 409: open → resolved, open → closed, open → in_response by hand, anything → open or merged by hand, verify twice", () => {
    for (const to of ["resolved", "closed", "in_response", "open", "merged", "verified"] as const) {
      expect(code(() => setStatus(getDb(), COORD, { incidentId: inc, to, expectedFrom: "open", note: "n" })), to).not.toBe("ok");
    }
    verify(getDb(), COORD, { incidentId: inc, expectedFrom: "open", what: "w", how: "h" });
    expect(code(() => verify(getDb(), COORD, { incidentId: inc, expectedFrom: "open", what: "w", how: "h" }))).toBe("conflict");
  });

  it("a stale expectedFrom is 409 and changes nothing", () => {
    verify(getDb(), COORD, { incidentId: inc, expectedFrom: "open", what: "w", how: "h" });
    const before = snapshot();
    expect(code(() => setStatus(getDb(), COORD, { incidentId: inc, to: "dismissed", expectedFrom: "open", note: "late" }))).toBe("conflict");
    expect(snapshot()).toEqual(before);
  });

  it("linking a report into a dismissed, resolved or closed incident reopens it and flags it; reopened incidents sort first", () => {
    setStatus(getDb(), COORD, { incidentId: inc, to: "dismissed", expectedFrom: "open", note: "Looked like a prank" });
    save(R[1]);
    save(R[2]);
    link(getDb(), COORD, { reportId: R[1], incidentId: inc, expectedFrom: incidentOf(getDb(), R[1])! });
    const v = viewIncident(getDb(), COORD, inc);
    expect(v.incident).toMatchObject({ status: "open", reopened: true });
    expect(v.timeline.at(-1)).toMatchObject({ type: "reopened", actor_kind: "system" });
    expect(listIncidents(getDb(), COORD)[0].id).toBe(inc);
    // the next coordinator decision clears the flag
    verify(getDb(), COORD, { incidentId: inc, expectedFrom: "open", what: "w", how: "h" });
    expect(viewIncident(getDb(), COORD, inc).incident.reopened).toBe(false);
  });

  it("priority is set only by a coordinator and is recorded from → to", () => {
    setPriority(getDb(), COORD, { incidentId: inc, priority: "urgent" });
    setPriority(getDb(), COORD, { incidentId: inc, priority: "high" });
    const v = viewIncident(getDb(), COORD, inc);
    expect(v.incident.priority).toBe("high");
    expect(v.timeline.filter((e) => e.type === "priority_set").map((e) => [e.from_value, e.to_value])).toEqual([[null, "urgent"], ["urgent", "high"]]);
    expect(code(() => setPriority(getDb(), COORD, { incidentId: inc, priority: "extreme" as never }))).toBe("invalid");
  });
});

describe("N1: only a coordinator may write or read incidents", () => {
  beforeEach(() => { save(R[0]); save(R[1]); });

  it.each(NOT_COORD.map((a) => [a.kind, a] as const))("%s is refused on every write and read, and nothing changes", (_k, actor) => {
    const a = incidentOf(getDb(), R[0])!;
    const b = incidentOf(getDb(), R[1])!;
    const before = snapshot();
    const incidentsBefore = getDb().prepare("select * from incidents order by id").all();
    expect(code(() => link(getDb(), actor, { reportId: R[1], incidentId: a, expectedFrom: b }))).toBe("forbidden");
    expect(code(() => unlink(getDb(), actor, { reportId: R[0], expectedIncident: a }))).toBe("forbidden");
    expect(code(() => verify(getDb(), actor, { incidentId: a, expectedFrom: "open", what: "w", how: "h" }))).toBe("forbidden");
    expect(code(() => setStatus(getDb(), actor, { incidentId: a, to: "dismissed", expectedFrom: "open", note: "n" }))).toBe("forbidden");
    expect(code(() => setPriority(getDb(), actor, { incidentId: a, priority: "urgent" }))).toBe("forbidden");
    expect(code(() => viewIncident(getDb(), actor, a))).toBe("forbidden");
    expect(code(() => listIncidents(getDb(), actor))).toBe("forbidden");
    expect(snapshot()).toEqual(before);
    expect(getDb().prepare("select * from incidents order by id").all()).toEqual(incidentsBefore);
  });

  it("a missing actor is refused", () => {
    expect(code(() => listIncidents(getDb(), undefined as never))).toBe("forbidden");
  });
});

describe("N2: the database itself refuses to rewrite history", () => {
  it("UPDATE and DELETE on events and report_events fail", () => {
    save(R[0]);
    expect(() => getDb().prepare("update events set note = 'x'").run()).toThrow(/append-only/);
    expect(() => getDb().prepare("delete from events").run()).toThrow(/append-only/);
    expect(() => getDb().prepare("update report_events set reason = 'x'").run()).toThrow(/append-only/);
    expect(() => getDb().prepare("delete from report_events").run()).toThrow(/append-only/);
  });
});

// ---- S4: people counts and the AI-suggested priority ----------------------------------------------------------

const saveWith = (id: string, people: string, situation: string, note: string) => {
  const v = validateReport({ id, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-05T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note, people, situation });
  if (!v.ok) throw new Error(v.reason);
  saveReport(getDb(), v.report);
};
const aiSays = (priority: string): AiAssessmentProvider => ({
  name: "fake", model: "fake-1",
  // evidence quotes the report's own text (S5: anything else is refused as evidence_not_in_report)
  assess: async (input) => ({ incident_type: "possible_trapped_people", priority, confidence: 0.8, evidence: [String(input.text).slice(0, 8)], missing_information: [], possible_related_report_ids: [], recommended_human_action: "A responder should check.", uncertainty: [], summary: "A short summary.", requires_human_review: true }),
});
const fast = { timeoutMs: 30, maxAttempts: 1, sleep: async () => {} };

describe("S4: people counts", () => {
  beforeEach(() => {
    saveWith(R[0], "2-5", "trapped", "building fell, people trapped");
    saveWith(R[1], "1", "trapped", "one person stuck under the stairs");
    link(getDb(), COORD, { reportId: R[1], incidentId: incidentOf(getDb(), R[0])!, expectedFrom: incidentOf(getDb(), R[1])! });
  });

  it("the view keeps each report's count with its source, flags the conflict, and never totals them", () => {
    const v = viewIncident(getDb(), COORD, incidentOf(getDb(), R[0])!);
    expect(v.people).toHaveLength(1);
    expect(v.people[0]).toMatchObject({ condition: "possibly_trapped", conflict: true, verified: null });
    expect(v.people[0].sources.map((s) => [s.sourceId, s.min, s.max])).toEqual([[R[0], 2, 5], [R[1], 1, 1]]);
    // the only numbers anywhere in the people view are the sources' own bounds (2, 5, 1): no 3, 6 or other derived value
    const numbers = JSON.stringify(v.people).match(/"(min|max)":(\d+)/g) ?? [];
    expect(numbers.sort()).toEqual(['"max":1', '"max":5', '"min":1', '"min":2']);
  });

  it("after an unlink the conflict and the people view are recomputed from the reports each incident holds now", () => {
    const a = incidentOf(getDb(), R[0])!;
    const b = unlink(getDb(), COORD, { reportId: R[1], expectedIncident: a });
    expect(viewIncident(getDb(), COORD, a).people[0]).toMatchObject({ conflict: false, sources: [expect.objectContaining({ sourceId: R[0] })] });
    expect(viewIncident(getDb(), COORD, b).people[0].sources.map((s) => s.sourceId)).toEqual([R[1]]);
  });

  it("a link that would leave a verified count behind on an emptied incident is refused (the official count must stay visible)", () => {
    saveWith(R[2], "1", "injured", "one injured");
    const c = incidentOf(getDb(), R[2])!;
    recordVerifiedCount(getDb(), COORD, { incidentId: c, condition: "injured", min: 1, max: 1, note: null });
    expect(code(() => link(getDb(), COORD, { reportId: R[2], incidentId: incidentOf(getDb(), R[0])!, expectedFrom: c }))).toBe("conflict");
    expect(incidentOf(getDb(), R[2])).toBe(c);
  });

  it("a hazard report contributes no people count", () => {
    const v = validateReport({ id: "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760299", kind: "hazard", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-05T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", hazard_type: "blocked", edge_id: "123044741-4961749682-0" });
    if (!v.ok) throw new Error(v.reason);
    saveReport(getDb(), v.report);
    expect(viewIncident(getDb(), COORD, incidentOf(getDb(), v.report.id)!).people).toEqual([]);
  });

  it("a coordinator records a verified count; it is shown with name and organisation, in the history, and reports stay beside it", () => {
    const inc = incidentOf(getDb(), R[0])!;
    const before = snapshot();
    recordVerifiedCount(getDb(), COORD, { incidentId: inc, condition: "possibly_trapped", min: 3, max: 3, note: "Neighbour counted three" });
    expectPreserved(before);
    const v = viewIncident(getDb(), COORD, inc);
    expect(v.people[0].verified).toMatchObject({ min: 3, max: 3, username: "coord.amina", organisation: ORG, note: "Neighbour counted three" });
    expect(v.people[0].sources).toHaveLength(2);
    expect(v.timeline.at(-1)).toMatchObject({ type: "count_verified", username: "coord.amina", organisation: ORG, from_value: "possibly_trapped", to_value: "3" });
  });

  it.each(NOT_COORD.map((a) => [a.kind, a] as const))("%s cannot record a verified count, and nothing is written", (_k, actor) => {
    const inc = incidentOf(getDb(), R[0])!;
    expect(code(() => recordVerifiedCount(getDb(), actor, { incidentId: inc, condition: "possibly_trapped", min: 3, max: 3, note: null }))).toBe("forbidden");
    expect(getDb().prepare("select count(*) c from people_counts").get()).toEqual({ c: 0 });
  });

  it("bad counts are refused: negative, fractional, max below min, absurdly large, \"0 or more\" (says nothing), unknown condition; a merged incident is a conflict", () => {
    const inc = incidentOf(getDb(), R[0])!;
    for (const bad of [{ min: -1, max: 1 }, { min: 1.5, max: 2 }, { min: 4, max: 3 }, { min: 1, max: 100001 }, { min: 0, max: null }]) {
      expect(code(() => recordVerifiedCount(getDb(), COORD, { incidentId: inc, condition: "injured", ...bad, note: null })), JSON.stringify(bad)).toBe("invalid");
    }
    expect(code(() => recordVerifiedCount(getDb(), COORD, { incidentId: inc, condition: "dead" as never, min: 1, max: 1, note: null }))).toBe("invalid");
    const merged = getDb().prepare("select id from incidents where status = 'merged'").get() as { id: string };
    expect(code(() => recordVerifiedCount(getDb(), COORD, { incidentId: merged.id, condition: "injured", min: 1, max: 1, note: null }))).toBe("conflict");
    expect(getDb().prepare("select count(*) c from people_counts").get()).toEqual({ c: 0 });
  });

  it("verified counts are history: the database refuses to change or delete them", () => {
    recordVerifiedCount(getDb(), COORD, { incidentId: incidentOf(getDb(), R[0])!, condition: "possibly_trapped", min: 3, max: 3, note: null });
    expect(() => getDb().prepare("update people_counts set min = 9").run()).toThrow(/append-only/);
    expect(() => getDb().prepare("delete from people_counts").run()).toThrow(/append-only/);
  });
});

describe("S4: AI-suggested priority vs the coordinator's", () => {
  it("the view shows the most urgent AI priority as a suggestion; the official priority stays null until a coordinator sets it", async () => {
    saveWith(R[0], "2-5", "trapped", "building fell");
    saveWith(R[1], "1", "trapped", "one person stuck");
    await autoAssess(getDb(), R[0], { provider: aiSays("medium"), run: fast, sweep: 0 });
    await autoAssess(getDb(), R[1], { provider: aiSays("urgent"), run: fast, sweep: 0 });
    const a = incidentOf(getDb(), R[0])!;
    link(getDb(), COORD, { reportId: R[1], incidentId: a, expectedFrom: incidentOf(getDb(), R[1])! });
    const v = viewIncident(getDb(), COORD, a);
    expect(v.incident).toMatchObject({ priority: null, ai_suggested_priority: "urgent" });
    setPriority(getDb(), COORD, { incidentId: a, priority: "low" });
    expect(viewIncident(getDb(), COORD, a).incident).toMatchObject({ priority: "low", ai_suggested_priority: "urgent" });
  });

  it("the work list sorts by the coordinator's priority, else the AI suggestion; reopened incidents stay first", async () => {
    for (const id of R) saveWith(id, "1", "trapped", "people trapped inside");
    await autoAssess(getDb(), R[0], { provider: aiSays("low"), run: fast, sweep: 0 });
    await autoAssess(getDb(), R[1], { provider: aiSays("urgent"), run: fast, sweep: 0 });
    // R[2] has no assessment: it sorts after every incident that has a priority
    const [a, b, c] = R.map((id) => incidentOf(getDb(), id)!);
    expect(listIncidents(getDb(), COORD).map((i) => i.id)).toEqual([b, a, c]);
    setPriority(getDb(), COORD, { incidentId: c, priority: "high" });
    expect(listIncidents(getDb(), COORD).map((i) => i.id)).toEqual([b, c, a]);
    setPriority(getDb(), COORD, { incidentId: b, priority: "low" }); // the coordinator's call wins over the AI's urgent
    // c (high) first; a (AI low) and b (coordinator low) tie on "low", and b changed most recently
    expect(listIncidents(getDb(), COORD).map((i) => i.id)).toEqual([c, b, a]);
  });
});

// ---- S5: AI suggestions; only a coordinator's decision changes anything ------------------------------------------

describe("S5: AI suggestions", () => {
  const relates = (target: string, priority = "high"): AiAssessmentProvider => ({
    name: "fake", model: "fake-1",
    assess: async (input) => ({ incident_type: "possible_trapped_people", priority, confidence: 0.8, evidence: [String(input.text).slice(0, 8)], missing_information: [], possible_related_report_ids: input.nearby.some((n) => n.id === target) ? [target] : [], recommended_human_action: "A responder should check.", uncertainty: [], summary: "Possible trapped people (unconfirmed).", requires_human_review: true }),
  });
  beforeEach(async () => {
    saveWith(R[0], "2-5", "trapped", "building fell, people trapped");
    saveWith(R[1], "1", "trapped", "one person stuck under the stairs");
    await autoAssess(getDb(), R[1], { provider: relates(R[0]), run: fast, sweep: 0 });
  });
  const pending = (inc: string) => viewIncident(getDb(), COORD, inc).suggestions.filter((s) => s.decision === null);

  it("a stored assessment records its suggestions (link to the related report, the AI priority); nothing else changes", () => {
    const b = incidentOf(getDb(), R[1])!;
    const sugg = pending(b);
    expect(sugg.map((s) => [s.kind, s.target_report_id, s.value]).sort()).toEqual([["link", R[0], null], ["priority", null, "high"]]);
    expect(sugg[0]).toMatchObject({ provider: "fake", model: "fake-1", prompt_version: "triage-v2" });
    expect(incidentOf(getDb(), R[0])).not.toBe(b); // not linked by the AI
    expect(viewIncident(getDb(), COORD, b).incident.priority).toBeNull(); // not set by the AI
  });

  it("accepting a link suggestion links the reports under the coordinator's name; both incidents' history says who decided", () => {
    const b = incidentOf(getDb(), R[1])!;
    const s = pending(b).find((x) => x.kind === "link")!;
    decideSuggestion(getDb(), COORD, { suggestionId: s.id, decision: "accepted", note: null, expectedTargetIncident: s.target_incident_id });
    expect(incidentOf(getDb(), R[0])).toBe(b);
    const t = viewIncident(getDb(), COORD, b).timeline;
    expect(t.find((e) => e.type === "report_linked_in" && e.report_id === R[0])).toMatchObject({ username: "coord.amina" });
    expect(t.find((e) => e.type === "suggestion_accepted")).toMatchObject({ username: "coord.amina", organisation: ORG });
  });

  it("accepting a priority suggestion sets the official priority as the coordinator; rejecting changes nothing but is recorded", () => {
    const b = incidentOf(getDb(), R[1])!;
    const [link1, prio] = [pending(b).find((x) => x.kind === "link")!, pending(b).find((x) => x.kind === "priority")!];
    decideSuggestion(getDb(), COORD, { suggestionId: link1.id, decision: "rejected", note: "Different building" });
    expect(incidentOf(getDb(), R[0])).not.toBe(b);
    decideSuggestion(getDb(), COORD, { suggestionId: prio.id, decision: "accepted", note: null, expectedPriority: null });
    expect(viewIncident(getDb(), COORD, b).incident.priority).toBe("high");
    const t = viewIncident(getDb(), COORD, b).timeline;
    expect(t.find((e) => e.type === "suggestion_rejected")).toMatchObject({ note: "Different building", username: "coord.amina" });
    expect(t.find((e) => e.type === "priority_set")).toMatchObject({ username: "coord.amina", to_value: "high" });
  });

  it("a suggestion is decided once; a second decision is a conflict and the database refuses any edit or delete", () => {
    const s = pending(incidentOf(getDb(), R[1])!)[0];
    decideSuggestion(getDb(), COORD, { suggestionId: s.id, decision: "rejected", note: null });
    expect(code(() => decideSuggestion(getDb(), COORD, { suggestionId: s.id, decision: "accepted", note: null, expectedTargetIncident: s.target_incident_id, expectedPriority: null }))).toBe("conflict");
    expect(() => getDb().prepare("update suggestions set decision = 'accepted' where id = ?").run(s.id)).toThrow(/decided once/);
    const other = pending(incidentOf(getDb(), R[1])!)[0];
    expect(() => getDb().prepare("update suggestions set model = 'forged' where id = ?").run(other.id)).toThrow(/decided once/);
    expect(() => getDb().prepare("delete from suggestions").run()).toThrow(/append-only/);
  });

  it.each(NOT_COORD.map((a) => [a.kind, a] as const))("%s cannot decide a suggestion, and nothing changes", (_k, actor) => {
    const s = pending(incidentOf(getDb(), R[1])!)[0];
    const before = snapshot();
    expect(code(() => decideSuggestion(getDb(), actor, { suggestionId: s.id, decision: "accepted", note: null }))).toBe("forbidden");
    expect(snapshot()).toEqual(before);
    expect(viewIncident(getDb(), COORD, incidentOf(getDb(), R[1])!).suggestions.every((x) => x.decision === null)).toBe(true);
  });

  it("a link suggestion whose reports are already together is marked moot; accepting it is a conflict", () => {
    const b = incidentOf(getDb(), R[1])!;
    link(getDb(), COORD, { reportId: R[0], incidentId: b, expectedFrom: incidentOf(getDb(), R[0])! });
    const s = viewIncident(getDb(), COORD, b).suggestions.find((x) => x.kind === "link")!;
    expect(s.moot).toBe(true);
    expect(code(() => decideSuggestion(getDb(), COORD, { suggestionId: s.id, decision: "accepted", note: null, expectedTargetIncident: b }))).toBe("conflict");
  });

  it("review: accepting a link uses what the coordinator saw: if the other report moved since, 409 and nothing changes", () => {
    const b = incidentOf(getDb(), R[1])!;
    const s = pending(b).find((x) => x.kind === "link")!;
    const seen = s.target_incident_id!;
    saveWith(R[2], "1", "trapped", "a third report");
    link(getDb(), COORD, { reportId: R[0], incidentId: incidentOf(getDb(), R[2])!, expectedFrom: seen }); // someone else moved it
    expect(code(() => decideSuggestion(getDb(), COORD, { suggestionId: s.id, decision: "accepted", note: null, expectedTargetIncident: seen }))).toBe("conflict");
    expect(viewIncident(getDb(), COORD, b).suggestions.find((x) => x.id === s.id)!.decision).toBeNull();
  });

  it("review: accepting a priority uses the priority the coordinator saw; a changed priority is 409; an equal one is moot", () => {
    const b = incidentOf(getDb(), R[1])!;
    const prio = pending(b).find((x) => x.kind === "priority")!;
    setPriority(getDb(), COORD, { incidentId: b, priority: "urgent" });
    expect(code(() => decideSuggestion(getDb(), COORD, { suggestionId: prio.id, decision: "accepted", note: null, expectedPriority: null }))).toBe("conflict");
    expect(viewIncident(getDb(), COORD, b).incident.priority).toBe("urgent");
    setPriority(getDb(), COORD, { incidentId: b, priority: "high" });
    expect(viewIncident(getDb(), COORD, b).suggestions.find((x) => x.id === prio.id)!.moot).toBe(true);
  });

  it("review: when link() refuses (verified-count guard) the decision rolls back and stays open", () => {
    const b = incidentOf(getDb(), R[1])!;
    const s = pending(b).find((x) => x.kind === "link")!;
    recordVerifiedCount(getDb(), COORD, { incidentId: s.target_incident_id!, condition: "possibly_trapped", min: 2, max: 2, note: null });
    expect(code(() => decideSuggestion(getDb(), COORD, { suggestionId: s.id, decision: "accepted", note: null, expectedTargetIncident: s.target_incident_id }))).toBe("conflict");
    expect(viewIncident(getDb(), COORD, b).suggestions.find((x) => x.id === s.id)!.decision).toBeNull();
    expect(incidentOf(getDb(), R[0])).toBe(s.target_incident_id);
  });

  it("review: an unclassified assessment creates no suggestions", async () => {
    saveWith(R[2], "1", "other", "just a loud noise");
    await autoAssess(getDb(), R[2], { provider: { name: "fake", model: "f", assess: async () => ({ incident_type: "unclassified", priority: "unknown", confidence: 0.1, evidence: [], missing_information: [], possible_related_report_ids: [R[0]], recommended_human_action: "Human review required", uncertainty: [], summary: "", requires_human_review: true }) }, run: fast, sweep: 0 });
    expect(viewIncident(getDb(), COORD, incidentOf(getDb(), R[2])!).suggestions).toEqual([]);
  });

  it("unknown suggestion: not found; bad decision word: invalid", () => {
    expect(code(() => decideSuggestion(getDb(), COORD, { suggestionId: 999999, decision: "accepted", note: null }))).toBe("not_found");
    const s = pending(incidentOf(getDb(), R[1])!)[0];
    expect(code(() => decideSuggestion(getDb(), COORD, { suggestionId: s.id, decision: "maybe" as never, note: null }))).toBe("invalid");
  });
});

// S7: the coordinator's view shows each report's delivery state, so /ops can acknowledge a citizen's report (the only
// thing that turns the citizen's status to "a coordinator has seen your report").
describe("report state in the incident view (S7)", () => {
  it("a new report is received; after a coordinator acknowledges it, the view says acknowledged", () => {
    save(R[0]);
    const inc = incidentOf(getDb(), R[0]) as string;
    expect(viewIncident(getDb(), COORD, inc).reports[0].state).toBe("received");
    expect(applyVerify(getDb(), COORD, R[0], "acknowledged", undefined).status).toBe(200);
    expect(viewIncident(getDb(), COORD, inc).reports[0].state).toBe("acknowledged");
  });
});

// S8 part 1: the coordinator's list carries what the map and "Do this next" need, so the board needs no extra request
// per incident. All of it is read from what exists; nothing is added up across sources.
describe("board fields on the incident list (S8)", () => {
  const at = (id: string, device: string, lat: number, lon: number, people: string) => {
    const v = validateReport({ id, kind: "sos", device_id: device, created_at: "2026-11-07T10:00:00Z", lat, lon, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "wall fell, people trapped", people, situation: "trapped" });
    if (!v.ok) throw new Error(v.reason);
    saveReport(getDb(), v.report);
  };
  const listed = (id: string) => listIncidents(getDb(), COORD).find((i) => i.id === id)!;

  it("location is the middle of its reports; sources are distinct devices; a people-count conflict is flagged", async () => {
    at(R[0], "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", 23.7100, 90.4000, "1");
    at(R[1], "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e11", 23.7102, 90.4004, "6+");
    at(R[2], "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e11", 23.7104, 90.4002, "6+");
    const inc = incidentOf(getDb(), R[0])!;
    link(getDb(), COORD, { reportId: R[1], incidentId: inc, expectedFrom: incidentOf(getDb(), R[1])! });
    link(getDb(), COORD, { reportId: R[2], incidentId: inc, expectedFrom: incidentOf(getDb(), R[2])! });
    expect(listed(inc)).toMatchObject({ report_count: 3, sources: 2, people_conflict: true, location: { lat: 23.7102, lon: 90.4002 }, missions: [], ai: { status: "pending", confidence: null, uncertainty: [] } });
  });

  it("the AI part is the most urgent usable assessment's confidence and doubts; pending AI suggestions are counted", async () => {
    saveWith(R[0], "2-5", "trapped", "building fell");
    await autoAssess(getDb(), R[0], { provider: aiSays("urgent"), run: fast, sweep: 0 });
    const inc = incidentOf(getDb(), R[0])!;
    const pending = viewIncident(getDb(), COORD, inc).suggestions.filter((s) => s.decision === null).length;
    expect(listed(inc)).toMatchObject({ ai_suggested_priority: "urgent", ai: { status: "ok", confidence: 0.8, uncertainty: [] }, pending_suggestions: pending });
  });

  it("an 'unclassified' result is not shown as an assessment with a confidence (invariant 6)", async () => {
    saveWith(R[0], "2-5", "trapped", "building fell");
    const unclassified: AiAssessmentProvider = { name: "fake", model: "fake-1", assess: async () => ({ incident_type: "unclassified", priority: "unknown", confidence: 0, evidence: [], missing_information: [], possible_related_report_ids: [], recommended_human_action: "A responder should read the report.", uncertainty: [], summary: "", requires_human_review: true }) };
    await autoAssess(getDb(), R[0], { provider: unclassified, run: fast, sweep: 0 });
    expect(listed(incidentOf(getDb(), R[0])!).ai).toEqual({ status: "unavailable", confidence: null, uncertainty: [] });
  });

  it("S8 part 2: each report carries its position (for the grid), and a mission says when its team was on site", () => {
    saveWith(R[0], "2-5", "trapped", "building fell");
    const inc = incidentOf(getDb(), R[0])!;
    ensureTeam(getDb(), { name: "Rescue Unit Kestrel (simulated)", organisation: "Riverside Emergency Coordination (simulated)", capabilities: "search" });
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: "Rescue Unit Kestrel (simulated)", brief: "Search" });
    expect(listed(inc).reports[0]).toMatchObject({ id: R[0], lat: 23.7691, lon: 90.3668 });
    expect(listed(inc).missions[0].on_site_at).toBeNull();
    for (const [to, from] of [["acknowledged", "requested"], ["en_route", "acknowledged"], ["on_site", "en_route"]] as const) {
      updateMission(getDb(), COORD, { missionId: m, to, expectedFrom: from, rescued: null, note: null });
    }
    expect(listed(inc).missions[0].on_site_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("a mission says when its team last submitted a field observation (a note on site or at completion) or a rescued count", () => {
    saveWith(R[0], "2-5", "trapped", "building fell");
    const inc = incidentOf(getDb(), R[0])!;
    ensureTeam(getDb(), { name: "Rescue Unit Kestrel (simulated)", organisation: "Riverside Emergency Coordination (simulated)", capabilities: "search" });
    const step = (m: string, to: "acknowledged" | "en_route" | "on_site" | "completion_reported" | "aborted", from: string, note: string | null, rescued: number | null = null) =>
      updateMission(getDb(), COORD, { missionId: m, to, expectedFrom: from as never, rescued, note });
    const a = requestMission(getDb(), COORD, { incidentId: inc, team: "Rescue Unit Kestrel (simulated)", brief: "Search" });
    step(a, "acknowledged", "requested", "on our way soon");
    step(a, "en_route", "acknowledged", "traffic");
    step(a, "on_site", "en_route", null);
    expect(listed(inc).missions[0].observed_at).toBeNull(); // on site, nothing observed yet; notes before arriving don't count
    step(a, "aborted", "on_site", "lane blocked"); // a coordinator's abort reason is not a field observation
    expect(listed(inc).missions[0].observed_at).toBeNull();
    const b = requestMission(getDb(), COORD, { incidentId: inc, team: "Rescue Unit Kestrel (simulated)", brief: "Again" });
    step(b, "acknowledged", "requested", null);
    step(b, "en_route", "acknowledged", null);
    step(b, "on_site", "en_route", "two people under the stairs, one talking");
    const afterNote = listed(inc).missions.find((m) => m.id === b)!.observed_at;
    expect(afterNote).toMatch(/^\d{4}-/);
    step(b, "completion_reported", "on_site", null, 2);
    expect(Date.parse(listed(inc).missions.find((m) => m.id === b)!.observed_at!)).toBeGreaterThanOrEqual(Date.parse(afterNote!));
  });

  it("missions are listed with their team and state, and leave the list's location alone", () => {
    saveWith(R[0], "2-5", "trapped", "building fell");
    const inc = incidentOf(getDb(), R[0])!;
    ensureTeam(getDb(), { name: "Rescue Unit Kestrel (simulated)", organisation: "Riverside Emergency Coordination (simulated)", capabilities: "search" });
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: "Rescue Unit Kestrel (simulated)", brief: "Search" });
    expect(listed(inc).missions).toEqual([{ id: m, team: "Rescue Unit Kestrel (simulated)", status: "requested", on_site_at: null, observed_at: null }]);
    expect(listed(inc).location).toEqual({ lat: 23.7691, lon: 90.3668 });
  });
});
