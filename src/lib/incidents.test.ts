import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CITIZEN, SYSTEM, type Actor } from "./access";
import { closeDb, getDb } from "./db";
import { IncidentError, incidentOf, link, listIncidents, setPriority, setStatus, unlink, verify, viewIncident } from "./incidents";
import { saveReport } from "./reports";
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
