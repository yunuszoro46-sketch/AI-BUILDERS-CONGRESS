import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CITIZEN, SYSTEM, type Actor } from "./access";
import { closeDb, getDb } from "./db";
import { IncidentError, incidentOf, link, setStatus, verify, viewIncident } from "./incidents";
import { ensureTeam, listMissions, listTeams, MissionError, requestMission, updateMission, type MissionStatus } from "./missions";
import { saveReport } from "./reports";
import { validateReport } from "./validate";

// S6 (SPEC §2 mission transitions, N1, N2; Product Direction v2): rescue missions with simulated teams. Only a coordinator
// requests, approves completion or aborts; the field steps are taken by a responder of the assigned team (or recorded by
// a coordinator under their own name). A responder of another team is refused even with the mission id. Every change is
// history with actor and time; a stale view is a conflict; completing a mission never resolves its incident; rescued
// counts are their own source and are never added to what reports said.

const ORG = "Riverside Emergency Coordination (simulated)";
const KESTREL = "Rescue Unit Kestrel (simulated)";
const HERON = "Rescue Unit Heron (simulated)";
const COORD: Actor = { kind: "coordinator", userId: "u-coord", username: "coord.amina", organisation: ORG };
const K1: Actor = { kind: "field_responder", userId: "u-k1", username: "field.kestrel", organisation: ORG, team: KESTREL };
const H1: Actor = { kind: "field_responder", userId: "u-h1", username: "field.heron", organisation: ORG, team: HERON };
const R = ["3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760601", "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760602"];

const save = (id: string, people = "2-5") => {
  const v = validateReport({ id, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-06T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "building fell on Road 5, people trapped", people, situation: "trapped" });
  if (!v.ok) throw new Error(v.reason);
  saveReport(getDb(), v.report);
};
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof MissionError || e instanceof IncidentError) return e.code;
    throw e;
  }
  return "ok";
};
const history = (missionId: string) => getDb().prepare("select * from mission_updates where mission_id = ? order by id").all(missionId) as Record<string, unknown>[];
const status = (missionId: string) => (getDb().prepare("select status from missions where id = ?").get(missionId) as { status: MissionStatus }).status;
const walk = (m: string, actor: Actor, steps: MissionStatus[]) => {
  let from: MissionStatus = status(m);
  for (const to of steps) {
    // a completion report always carries a rescued count (0 allowed)
    updateMission(getDb(), actor, { missionId: m, to, expectedFrom: from, note: null, rescued: to === "completion_reported" ? 0 : null });
    from = to;
  }
};

let inc: string;
beforeEach(() => {
  closeDb();
  ensureTeam(getDb(), { name: KESTREL, organisation: ORG, capabilities: "collapsed-structure search (simulated)" });
  ensureTeam(getDb(), { name: HERON, organisation: ORG, capabilities: "first aid, light rescue (simulated)" });
  save(R[0]);
  inc = incidentOf(getDb(), R[0])!;
});
afterEach(() => closeDb());

// S8: a simulated team has a declared base (a real station from OSM) so the board can suggest the nearest free team by
// straight-line distance. A base is a fixed attribute, never a tracked position.
describe("team bases (S8)", () => {
  it("a team made with a base lists it; a team without one lists null", () => {
    ensureTeam(getDb(), { name: "Rescue Unit Test (simulated)", organisation: ORG, capabilities: "x", base: { lat: 23.72162, lon: 90.39032, label: "Lalbagh Fire Station" } });
    const teams = listTeams(getDb(), COORD);
    expect(teams.find((t) => t.name === "Rescue Unit Test (simulated)")?.base).toEqual({ lat: 23.72162, lon: 90.39032, label: "Lalbagh Fire Station" });
    expect(teams.find((t) => t.name === KESTREL)?.base).toBeNull();
  });
  it("ensureTeam sets a missing base on an existing team, and never moves one already set", () => {
    ensureTeam(getDb(), { name: KESTREL, organisation: ORG, capabilities: "x", base: { lat: 23.7, lon: 90.4, label: "A" } });
    ensureTeam(getDb(), { name: KESTREL, organisation: ORG, capabilities: "x", base: { lat: 23.8, lon: 90.5, label: "B" } });
    expect(listTeams(getDb(), COORD).find((t) => t.name === KESTREL)?.base).toEqual({ lat: 23.7, lon: 90.4, label: "A" });
  });
});

describe("teams", () => {
  it("teams are simulated and listed for a coordinator", () => {
    expect(listTeams(getDb(), COORD).map((t) => [t.name, t.simulated])).toEqual([[HERON, true], [KESTREL, true]]);
    expect(code(() => listTeams(getDb(), K1))).toBe("forbidden");
  });
});

describe("the mission lifecycle (acceptance 1–7, 14)", () => {
  it("a coordinator requests a team; the incident moves to in_response under the same coordinator", () => {
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search the collapsed stairwell" });
    expect(status(m)).toBe("requested");
    const v = viewIncident(getDb(), COORD, inc);
    expect(v.incident.status).toBe("in_response");
    expect(v.timeline.at(-1)).toMatchObject({ type: "status_changed", from_value: "open", to_value: "in_response", username: "coord.amina" });
    expect(history(m)[0]).toMatchObject({ from_status: null, to_status: "requested", username: "coord.amina", organisation: ORG });
  });

  it("the assigned team walks it through; the coordinator approves; every step records who and when", () => {
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    walk(m, K1, ["acknowledged", "en_route", "on_site"]);
    updateMission(getDb(), K1, { missionId: m, to: "completion_reported", expectedFrom: "on_site", rescued: 2, note: "Two people brought out of the stairwell" });
    updateMission(getDb(), COORD, { missionId: m, to: "completed", expectedFrom: "completion_reported", rescued: null, note: null });
    expect(status(m)).toBe("completed");
    const h = history(m);
    expect(h.map((x) => x.to_status)).toEqual(["requested", "acknowledged", "en_route", "on_site", "completion_reported", "completed"]);
    expect(h.slice(1, 5).every((x) => x.username === "field.kestrel")).toBe(true);
    expect(h[5]).toMatchObject({ username: "coord.amina" });
    expect(h.every((x) => typeof x.at === "string" && !Number.isNaN(Date.parse(x.at as string)))).toBe(true);
    expect(h[4]).toMatchObject({ rescued: 2, note: "Two people brought out of the stairwell" });
  });

  it("a coordinator aborts with a reason, at any point before completed; the history is kept", () => {
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    walk(m, K1, ["acknowledged", "en_route"]);
    expect(code(() => updateMission(getDb(), COORD, { missionId: m, to: "aborted", expectedFrom: "en_route", rescued: null, note: "" }))).toBe("invalid");
    updateMission(getDb(), COORD, { missionId: m, to: "aborted", expectedFrom: "en_route", rescued: null, note: "Road blocked; second team needed" });
    expect(status(m)).toBe("aborted");
    expect(history(m).map((x) => x.to_status)).toEqual(["requested", "acknowledged", "en_route", "aborted"]);
    expect(history(m).at(-1)).toMatchObject({ note: "Road blocked; second team needed", username: "coord.amina" });
  });
});

// S8 (fix first): "in response" means a team is (or was) working on it. Once every mission of the incident is aborted
// it goes back to the status it had when the team was requested, recorded under the coordinator who aborted.
describe("leaving in response when every mission is aborted (S8)", () => {
  const incidentStatus = () => viewIncident(getDb(), COORD, inc).incident.status;
  const abort = (m: string, from: MissionStatus) => updateMission(getDb(), COORD, { missionId: m, to: "aborted", expectedFrom: from, rescued: null, note: "Lane blocked" });

  it("an open incident whose only mission is aborted is open again, and the history says why and who", () => {
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    expect(incidentStatus()).toBe("in_response");
    abort(m, "requested");
    expect(incidentStatus()).toBe("open");
    const last = viewIncident(getDb(), COORD, inc).timeline.filter((e) => e.type === "status_changed").at(-1);
    expect(last).toMatchObject({ from_value: "in_response", to_value: "open", username: "coord.amina" });
    expect(last?.note).toMatch(/aborted/);
  });

  it("a verified incident goes back to verified, not open", () => {
    verify(getDb(), COORD, { incidentId: inc, expectedFrom: "open", what: "collapse", how: "phone call" });
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    abort(m, "requested");
    expect(incidentStatus()).toBe("verified");
  });

  it("it stays in response while another mission is still active, and leaves only when the last one is aborted", () => {
    const a = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    const b = requestMission(getDb(), COORD, { incidentId: inc, team: HERON, brief: "First aid" });
    abort(a, "requested");
    expect(incidentStatus()).toBe("in_response");
    abort(b, "requested");
    expect(incidentStatus()).toBe("open");
  });

  it("a completed mission keeps it in response (a team did the work; the coordinator resolves it)", () => {
    const a = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    const b = requestMission(getDb(), COORD, { incidentId: inc, team: HERON, brief: "First aid" });
    walk(a, K1, ["acknowledged", "en_route", "on_site", "completion_reported"]);
    walk(a, COORD, ["completed"]);
    abort(b, "requested");
    expect(incidentStatus()).toBe("in_response");
  });

  it("a team can be requested again afterwards", () => {
    const a = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    abort(a, "requested");
    requestMission(getDb(), COORD, { incidentId: inc, team: HERON, brief: "Second try" });
    expect(incidentStatus()).toBe("in_response");
  });
});

describe("permissions (acceptance 8, 9; N1)", () => {
  let m: string;
  beforeEach(() => { m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" }); });

  it("a responder of another team is refused on every step, even with the mission id, and nothing changes", () => {
    const steps: [MissionStatus, MissionStatus][] = [["requested", "acknowledged"], ["acknowledged", "en_route"], ["en_route", "on_site"], ["on_site", "completion_reported"]];
    for (const [from, to] of steps) {
      expect(code(() => updateMission(getDb(), H1, { missionId: m, to, expectedFrom: from, rescued: to === "completion_reported" ? 1 : null, note: null })), to).toBe("forbidden");
      updateMission(getDb(), K1, { missionId: m, to, expectedFrom: from, rescued: to === "completion_reported" ? 1 : null, note: null });
    }
    expect(history(m).every((h) => h.username !== "field.heron")).toBe(true);
    expect(listMissions(getDb(), H1)).toEqual([]);
  });

  it("a coordinator may record a field step; it is recorded under the coordinator's own name", () => {
    updateMission(getDb(), COORD, { missionId: m, to: "acknowledged", expectedFrom: "requested", rescued: null, note: "Team called in by radio (simulated)" });
    expect(history(m).at(-1)).toMatchObject({ to_status: "acknowledged", username: "coord.amina" });
  });

  it("a missing actor is refused, never a crash", () => {
    expect(code(() => updateMission(getDb(), undefined as never, { missionId: m, to: "acknowledged", expectedFrom: "requested", rescued: null, note: null }))).toBe("forbidden");
    expect(code(() => listMissions(getDb(), undefined as never))).toBe("forbidden");
    expect(code(() => listTeams(getDb(), undefined as never))).toBe("forbidden");
    expect(code(() => requestMission(getDb(), undefined as never, { incidentId: inc, team: KESTREL, brief: "x" }))).toBe("forbidden");
  });

  it.each([["citizen", CITIZEN], ["system", SYSTEM], ["kestrel responder", K1]] as const)("%s cannot request a mission", (_n, actor) => {
    expect(code(() => requestMission(getDb(), actor, { incidentId: inc, team: KESTREL, brief: "x" }))).toBe("forbidden");
  });

  it("only a coordinator approves completion or aborts; a responder cannot, even of the assigned team", () => {
    walk(m, K1, ["acknowledged", "en_route", "on_site", "completion_reported"]);
    expect(code(() => updateMission(getDb(), K1, { missionId: m, to: "completed", expectedFrom: "completion_reported", rescued: null, note: null }))).toBe("forbidden");
    expect(code(() => updateMission(getDb(), K1, { missionId: m, to: "aborted", expectedFrom: "completion_reported", rescued: null, note: "x" }))).toBe("forbidden");
  });

  it("citizens and the system cannot update or list missions", () => {
    for (const a of [CITIZEN, SYSTEM]) {
      expect(code(() => updateMission(getDb(), a, { missionId: m, to: "acknowledged", expectedFrom: "requested", rescued: null, note: null }))).toBe("forbidden");
      expect(code(() => listMissions(getDb(), a))).toBe("forbidden");
    }
  });

  it("a responder lists only their own team's missions; a coordinator lists all", () => {
    const m2 = requestMission(getDb(), COORD, { incidentId: inc, team: HERON, brief: "First aid" });
    expect(listMissions(getDb(), K1).map((x) => x.id)).toEqual([m]);
    expect(listMissions(getDb(), H1).map((x) => x.id)).toEqual([m2]);
    expect(listMissions(getDb(), COORD).map((x) => x.id).sort()).toEqual([m, m2].sort());
  });
});

describe("integrity (acceptance 10, 11; N2)", () => {
  let m: string;
  beforeEach(() => { m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" }); });

  it("a stale expectation is a conflict and changes nothing", () => {
    walk(m, K1, ["acknowledged"]);
    expect(code(() => updateMission(getDb(), K1, { missionId: m, to: "en_route", expectedFrom: "requested", rescued: null, note: null }))).toBe("conflict");
    expect(status(m)).toBe("acknowledged");
    expect(history(m)).toHaveLength(2);
  });

  it.each([
    ["requested", "on_site"], ["requested", "completed"], ["acknowledged", "completion_reported"], ["en_route", "acknowledged"],
  ] as [MissionStatus, MissionStatus][])("%s -> %s is refused", (from, to) => {
    const order: MissionStatus[] = ["acknowledged", "en_route", "on_site", "completion_reported"];
    walk(m, K1, order.slice(0, order.indexOf(from as never) + 1));
    // a valid count, so the step order is what gets refused
    expect(code(() => updateMission(getDb(), COORD, { missionId: m, to, expectedFrom: from, rescued: to === "completion_reported" ? 0 : null, note: null }))).toBe("conflict");
  });

  it("nothing happens after completed or aborted", () => {
    updateMission(getDb(), COORD, { missionId: m, to: "aborted", expectedFrom: "requested", rescued: null, note: "Duplicate request" });
    expect(code(() => updateMission(getDb(), COORD, { missionId: m, to: "acknowledged", expectedFrom: "aborted", rescued: null, note: null }))).toBe("conflict");
    expect(code(() => updateMission(getDb(), COORD, { missionId: m, to: "aborted", expectedFrom: "aborted", rescued: null, note: "again" }))).toBe("conflict");
  });

  it("a rescued count is a whole number from 0 to 10000, only with a completion report", () => {
    walk(m, K1, ["acknowledged", "en_route", "on_site"]);
    for (const bad of [-1, 1.5, 10001]) {
      expect(code(() => updateMission(getDb(), K1, { missionId: m, to: "completion_reported", expectedFrom: "on_site", rescued: bad, note: null }))).toBe("invalid");
    }
    expect(code(() => updateMission(getDb(), COORD, { missionId: m, to: "aborted", expectedFrom: "on_site", rescued: 3, note: "x" }))).toBe("invalid");
    expect(code(() => updateMission(getDb(), K1, { missionId: m, to: "completion_reported", expectedFrom: "on_site", rescued: null, note: null }))).toBe("invalid"); // a completion report says how many
    expect(status(m)).toBe("on_site");
  });

  it("a mission's requester and other columns cannot be rewritten in the database", () => {
    expect(() => getDb().prepare("update missions set requested_username = 'x', requested_organisation = 'y' where id = ?").run(m)).toThrow(/never rewritten/);
    expect(() => getDb().prepare("update missions set brief = 'x' where id = ?").run(m)).toThrow(/never rewritten/);
  });

  it("mission history is append-only in the database", () => {
    expect(() => getDb().prepare("update mission_updates set note = 'x'").run()).toThrow(/append-only/);
    expect(() => getDb().prepare("delete from mission_updates").run()).toThrow(/append-only/);
    expect(() => getDb().prepare("delete from missions").run()).toThrow(/append-only|never deleted/);
  });

  it("a mission is requested only on an open, verified or in_response incident, and only for a known team", () => {
    expect(code(() => requestMission(getDb(), COORD, { incidentId: inc, team: "No Such Team", brief: "x" }))).toBe("not_found");
    save(R[1]);
    const other = incidentOf(getDb(), R[1])!;
    setStatus(getDb(), COORD, { incidentId: other, to: "dismissed", expectedFrom: "open", note: "duplicate" });
    expect(code(() => requestMission(getDb(), COORD, { incidentId: other, team: KESTREL, brief: "x" }))).toBe("conflict");
    expect(code(() => requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "" }))).toBe("invalid");
  });
});

describe("incident independence and counts (acceptance 12, 13)", () => {
  it("completing a mission never resolves or closes its incident; the coordinator still does that", () => {
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    walk(m, K1, ["acknowledged", "en_route", "on_site"]);
    updateMission(getDb(), K1, { missionId: m, to: "completion_reported", expectedFrom: "on_site", rescued: 2, note: null });
    updateMission(getDb(), COORD, { missionId: m, to: "completed", expectedFrom: "completion_reported", rescued: null, note: null });
    expect(viewIncident(getDb(), COORD, inc).incident.status).toBe("in_response");
    setStatus(getDb(), COORD, { incidentId: inc, to: "resolved", expectedFrom: "in_response", note: null });
    expect(viewIncident(getDb(), COORD, inc).incident.status).toBe("resolved");
  });

  it("a rescued count carries its mission's status: awaiting approval, approved, or from an aborted mission", () => {
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    walk(m, K1, ["acknowledged", "en_route", "on_site"]);
    updateMission(getDb(), K1, { missionId: m, to: "completion_reported", expectedFrom: "on_site", rescued: 3, note: null });
    const rescued = () => viewIncident(getDb(), COORD, inc).people.find((p) => p.condition === "rescued")!.sources[0];
    expect(rescued()).toMatchObject({ kind: "mission", min: 3, mission_status: "completion_reported" });
    updateMission(getDb(), COORD, { missionId: m, to: "aborted", expectedFrom: "completion_reported", rescued: null, note: "Wrong building" });
    expect(rescued()).toMatchObject({ kind: "mission", min: 3, mission_status: "aborted" });
  });

  it("an incident cannot be resolved while a mission is still active (a team would be left working on it)", () => {
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    expect(code(() => setStatus(getDb(), COORD, { incidentId: inc, to: "resolved", expectedFrom: "in_response", note: null }))).toBe("conflict");
    // S8: aborting the only mission now returns the incident to open (tested above), so the team finishes here instead.
    walk(m, K1, ["acknowledged", "en_route", "on_site", "completion_reported"]);
    walk(m, COORD, ["completed"]);
    setStatus(getDb(), COORD, { incidentId: inc, to: "resolved", expectedFrom: "in_response", note: null });
    expect(viewIncident(getDb(), COORD, inc).incident.status).toBe("resolved");
  });

  it("a finished mission no longer shows the team the incident's reports; an active one shows them with the situation", () => {
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    expect(listMissions(getDb(), K1)[0].incident.reports).toEqual([expect.objectContaining({ situation: "trapped", people: "2-5" })]);
    updateMission(getDb(), COORD, { missionId: m, to: "aborted", expectedFrom: "requested", rescued: null, note: "Not needed" });
    expect(listMissions(getDb(), K1)[0].incident.reports).toEqual([]);
  });

  it("rescued counts appear as their own source beside reported counts, never added or subtracted", () => {
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    walk(m, K1, ["acknowledged", "en_route", "on_site"]);
    updateMission(getDb(), K1, { missionId: m, to: "completion_reported", expectedFrom: "on_site", rescued: 2, note: null });
    const people = viewIncident(getDb(), COORD, inc).people;
    const trapped = people.find((p) => p.condition === "possibly_trapped")!;
    const rescued = people.find((p) => p.condition === "rescued")!;
    expect(trapped.sources.map((s) => [s.kind, s.min, s.max])).toEqual([["report", 2, 5]]);
    expect(rescued.sources).toEqual([expect.objectContaining({ kind: "mission", sourceId: m, min: 2, max: 2, team: KESTREL })]);
    expect(rescued.conflict).toBe(false);
    const numbers = JSON.stringify(people).match(/"(min|max)":(\d+)/g) ?? [];
    expect(numbers.sort()).toEqual(['"max":2', '"max":5', '"min":2', '"min":2']); // nothing like 0–3 or 4–7
  });

  it("a link that would empty an incident that has a mission is refused (the mission must stay with its incident)", () => {
    requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    save(R[1]);
    expect(code(() => link(getDb(), COORD, { reportId: R[0], incidentId: incidentOf(getDb(), R[1])!, expectedFrom: inc }))).toBe("conflict");
    expect(incidentOf(getDb(), R[0])).toBe(inc);
  });

  it("the incident view lists its missions with their history", () => {
    const m = requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "Search" });
    walk(m, K1, ["acknowledged"]);
    const v = viewIncident(getDb(), COORD, inc);
    expect(v.missions).toEqual([expect.objectContaining({ id: m, team: KESTREL, status: "acknowledged", simulated: true })]);
    expect(v.missions[0].updates.map((u) => [u.to_status, u.username])).toEqual([["requested", "coord.amina"], ["acknowledged", "field.kestrel"]]);
  });
});
