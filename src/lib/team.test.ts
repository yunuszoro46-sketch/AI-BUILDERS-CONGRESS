import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CITIZEN, SYSTEM, type Actor } from "./access";
import { closeDb, getDb } from "./db";
import { IncidentError, incidentOf } from "./incidents";
import { ensureTeam, listMissions, requestMission, updateMission, type MissionStatus } from "./missions";
import { saveReport } from "./reports";
import { citizenMission, etaMinutes, recordPosition, recordSignal, SIGNAL_GAP_S } from "./team";
import { validateReport } from "./validate";

// S8b (owner, 7 Nov 2026; invariant 7 amendment): the citizen sees the team assigned to their report's incident: its
// name (SIMULATED), its state, an estimated straight-line distance and time, and when the team last updated — nothing
// about other reports or citizens. A team's position comes from the field phone's GPS (only while en route), a
// SIMULATED walk, or else its SIMULATED base. A citizen near the team can signal it; the team sees the signal.

const ORG = "Riverside Emergency Coordination (simulated)";
const HERON = "Rescue Unit Heron (simulated)";
const KESTREL = "Rescue Unit Kestrel (simulated)";
const COORD: Actor = { kind: "coordinator", userId: "u-coord", username: "coord.amina", organisation: ORG };
const H1: Actor = { kind: "field_responder", userId: "u-h1", username: "field.heron", organisation: ORG, team: HERON };
const K1: Actor = { kind: "field_responder", userId: "u-k1", username: "field.kestrel", organisation: ORG, team: KESTREL };
const R1 = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f790001";
const HERE = { lat: 23.7118, lon: 90.4048 };
const KOTOWALI = { lat: 23.70655, lon: 90.40886, label: "Kotowali Fire Station" };

const save = (id: string, at = HERE) => {
  const v = validateReport({ id, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-07T10:00:00Z", lat: at.lat, lon: at.lon, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "wall fell, two people trapped", situation: "trapped" });
  if (!v.ok) throw new Error(v.reason);
  saveReport(getDb(), v.report);
};
const code = (fn: () => unknown) => {
  try { fn(); } catch (e) { if (e instanceof IncidentError) return e.code; throw e; }
  return "ok";
};
const walk = (m: string, steps: MissionStatus[], actor: Actor = H1) => {
  let from = (getDb().prepare("select status from missions where id = ?").get(m) as { status: MissionStatus }).status;
  for (const to of steps) {
    updateMission(getDb(), actor, { missionId: m, to, expectedFrom: from, rescued: to === "completion_reported" ? 2 : null, note: null });
    from = to;
  }
};

let inc: string;
let m: string;
beforeEach(() => {
  closeDb();
  ensureTeam(getDb(), { name: HERON, organisation: ORG, capabilities: "x", base: KOTOWALI });
  ensureTeam(getDb(), { name: KESTREL, organisation: ORG, capabilities: "x" });
  save(R1);
  inc = incidentOf(getDb(), R1)!;
  m = requestMission(getDb(), COORD, { incidentId: inc, team: HERON, brief: "Search" });
});
afterEach(() => closeDb());

describe("citizenMission: what a citizen may see of the team (status contract, S8b)", () => {
  it("nothing before the team is on its way (requested or acknowledged)", () => {
    expect(citizenMission(getDb(), R1)).toBeNull();
    walk(m, ["acknowledged"]);
    expect(citizenMission(getDb(), R1)).toBeNull();
  });

  it("en route: team name, SIMULATED, state, straight-line distance from its SIMULATED base, estimated minutes, last update", () => {
    walk(m, ["acknowledged", "en_route"]);
    const c = citizenMission(getDb(), R1)!;
    expect(c).toMatchObject({ team: "Rescue Unit Heron", simulated: true, state: "en_route", distance_kind: "straight_line", team_position: { lat: KOTOWALI.lat, lon: KOTOWALI.lon, source: "base" } });
    expect(c.distance_m).toBeGreaterThan(550);
    expect(c.distance_m).toBeLessThan(750);
    expect(c.eta_min).toBe(etaMinutes(c.distance_m!));
    expect(c.updated_at).toMatch(/^\d{4}-/);
    expect(Object.keys(c).sort()).toEqual(["distance_kind", "distance_m", "eta_min", "simulated", "state", "team", "team_position", "updated_at"]);
  });

  it("uses the team's latest shared position (GPS or the SIMULATED walk) instead of the base, and its time as the last update", () => {
    walk(m, ["acknowledged", "en_route"]);
    recordPosition(getDb(), H1, { missionId: m, lat: 23.7110, lon: 90.4052, source: "simulated" });
    const c = citizenMission(getDb(), R1)!;
    expect(c.team_position).toMatchObject({ lat: 23.711, lon: 90.4052, source: "simulated" });
    expect(c.distance_m).toBeLessThan(120);
    const last = getDb().prepare("select at from team_positions order by id desc limit 1").get() as { at: string };
    expect(c.updated_at).toBe(last.at);
  });

  it("on site: 'on_site', no estimate needed", () => {
    walk(m, ["acknowledged", "en_route", "on_site"]);
    expect(citizenMission(getDb(), R1)).toMatchObject({ state: "on_site", eta_min: null });
  });

  it("once the team reports completion it is 'completed' for the citizen (\"The team marked this rescue as complete.\"), before any approval", () => {
    walk(m, ["acknowledged", "en_route", "on_site", "completion_reported"]);
    expect(citizenMission(getDb(), R1)).toMatchObject({ state: "completed", distance_m: null, team_position: null });
  });

  it("a mission aborted before the team set off says nothing: the citizen was never told a team was coming", () => {
    walk(m, ["acknowledged"]);
    updateMission(getDb(), COORD, { missionId: m, to: "aborted", expectedFrom: "acknowledged", rescued: null, note: "x" });
    expect(citizenMission(getDb(), R1)).toBeNull();
  });

  it("completed or aborted: only the team, the state and when; no distance or position", () => {
    walk(m, ["acknowledged", "en_route", "on_site", "completion_reported"]);
    walk(m, ["completed"], COORD);
    expect(citizenMission(getDb(), R1)).toMatchObject({ team: "Rescue Unit Heron", state: "completed", distance_m: null, eta_min: null, team_position: null });
    const other = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f790009";
    save(other, { lat: 23.715, lon: 90.40 });
    const m2 = requestMission(getDb(), COORD, { incidentId: incidentOf(getDb(), other)!, team: KESTREL, brief: "x" });
    for (const [to, from] of [["acknowledged", "requested"], ["en_route", "acknowledged"]] as const) updateMission(getDb(), K1, { missionId: m2, to, expectedFrom: from, rescued: null, note: null });
    updateMission(getDb(), COORD, { missionId: m2, to: "aborted", expectedFrom: "en_route", rescued: null, note: "not needed" });
    expect(citizenMission(getDb(), other)).toMatchObject({ team: "Rescue Unit Kestrel", state: "aborted", distance_m: null, team_position: null });
  });

  it("a new mission after an ended one: nothing until the new team is on its way", () => {
    walk(m, ["acknowledged"]);
    updateMission(getDb(), COORD, { missionId: m, to: "aborted", expectedFrom: "acknowledged", rescued: null, note: "x" });
    requestMission(getDb(), COORD, { incidentId: inc, team: KESTREL, brief: "again" });
    expect(citizenMission(getDb(), R1)).toBeNull();
  });

  it("an unknown report has no mission", () => {
    expect(citizenMission(getDb(), "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f799999")).toBeNull();
  });
});

describe("recordPosition: the team's own position, only while en route (N1)", () => {
  it("the assigned team or a coordinator may share it; another team, a citizen or the system may not", () => {
    walk(m, ["acknowledged", "en_route"]);
    expect(code(() => recordPosition(getDb(), K1, { missionId: m, lat: 23.71, lon: 90.40, source: "gps" }))).toBe("forbidden");
    expect(code(() => recordPosition(getDb(), CITIZEN, { missionId: m, lat: 23.71, lon: 90.40, source: "gps" }))).toBe("forbidden");
    expect(code(() => recordPosition(getDb(), SYSTEM, { missionId: m, lat: 23.71, lon: 90.40, source: "gps" }))).toBe("forbidden");
    expect(code(() => recordPosition(getDb(), H1, { missionId: m, lat: 23.71, lon: 90.40, source: "gps" }))).toBe("ok");
    expect(code(() => recordPosition(getDb(), COORD, { missionId: m, lat: 23.71, lon: 90.40, source: "simulated" }))).toBe("ok");
  });
  it("is refused unless the mission is en route; bad coordinates and sources are refused", () => {
    expect(code(() => recordPosition(getDb(), H1, { missionId: m, lat: 23.71, lon: 90.40, source: "gps" }))).toBe("conflict");
    walk(m, ["acknowledged", "en_route"]);
    expect(code(() => recordPosition(getDb(), H1, { missionId: m, lat: 123, lon: 90.40, source: "gps" }))).toBe("invalid");
    expect(code(() => recordPosition(getDb(), H1, { missionId: m, lat: 23.71, lon: 90.40, source: "radio" as never }))).toBe("invalid");
    expect(code(() => recordPosition(getDb(), H1, { missionId: "nope", lat: 23.71, lon: 90.40, source: "gps" }))).toBe("not_found");
    walk(m, ["on_site"]);
    expect(code(() => recordPosition(getDb(), H1, { missionId: m, lat: 23.71, lon: 90.40, source: "gps" }))).toBe("conflict");
  });
  it("positions are history: never rewritten or deleted", () => {
    walk(m, ["acknowledged", "en_route"]);
    recordPosition(getDb(), H1, { missionId: m, lat: 23.71, lon: 90.40, source: "gps" });
    expect(() => getDb().prepare("update team_positions set lat = 0").run()).toThrow(/append-only/);
    expect(() => getDb().prepare("delete from team_positions").run()).toThrow(/append-only/);
  });
});

describe("recordSignal: a citizen signals the team at their report (S8b)", () => {
  it("only while a team is en route or on site for that report's incident", () => {
    expect(code(() => recordSignal(getDb(), CITIZEN, R1, new Date()))).toBe("conflict");
    walk(m, ["acknowledged", "en_route"]);
    expect(code(() => recordSignal(getDb(), CITIZEN, R1, new Date()))).toBe("ok");
    expect(code(() => recordSignal(getDb(), CITIZEN, "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f799999", new Date()))).toBe("not_found");
    walk(m, ["on_site", "completion_reported"]);
    expect(code(() => recordSignal(getDb(), CITIZEN, R1, new Date()))).toBe("conflict"); // the team marked it complete
  });
  it("at most one signal per report every few seconds; repeats inside that gap are not stored", () => {
    walk(m, ["acknowledged", "en_route", "on_site"]);
    const t0 = new Date("2026-11-07T10:00:00Z");
    expect(recordSignal(getDb(), CITIZEN, R1, t0)).toEqual({ stored: true, at: t0.toISOString() });
    expect(recordSignal(getDb(), CITIZEN, R1, new Date(t0.getTime() + 2000))).toEqual({ stored: false, at: t0.toISOString() });
    expect(recordSignal(getDb(), CITIZEN, R1, new Date(t0.getTime() + SIGNAL_GAP_S * 1000 + 1)).stored).toBe(true);
  });
  it("only the citizen path signals: a coordinator or a team cannot fake one", () => {
    walk(m, ["acknowledged", "en_route"]);
    expect(code(() => recordSignal(getDb(), COORD, R1, new Date()))).toBe("forbidden");
    expect(code(() => recordSignal(getDb(), H1, R1, new Date()))).toBe("forbidden");
  });
  it("the team's mission list shows the latest signal with the person's pin; another team never sees it", () => {
    walk(m, ["acknowledged", "en_route"]);
    recordSignal(getDb(), CITIZEN, R1, new Date());
    const mine = listMissions(getDb(), H1).find((x) => x.id === m)!;
    expect(mine.signal).toMatchObject({ lat: HERE.lat, lon: HERE.lon });
    expect(mine.signal!.at).toMatch(/^\d{4}-/);
    expect(listMissions(getDb(), K1).some((x) => x.id === m)).toBe(false);
  });
  it("signals are history: never rewritten or deleted", () => {
    walk(m, ["acknowledged", "en_route"]);
    recordSignal(getDb(), CITIZEN, R1, new Date());
    expect(() => getDb().prepare("update signals set at = 'x'").run()).toThrow(/append-only/);
    expect(() => getDb().prepare("delete from signals").run()).toThrow(/append-only/);
  });
});

describe("listMissions: the team's last shared position (S8b, for its own distance to the person)", () => {
  it("carries the team's own SIMULATED base (the demo walk starts there); null for a team without one", () => {
    expect(listMissions(getDb(), H1)[0].base).toEqual(KOTOWALI);
  });
  it("is null until shared, then the latest", () => {
    walk(m, ["acknowledged", "en_route"]);
    expect(listMissions(getDb(), H1)[0].position).toBeNull();
    recordPosition(getDb(), H1, { missionId: m, lat: 23.7100, lon: 90.4060, source: "simulated" });
    expect(listMissions(getDb(), H1)[0].position).toMatchObject({ lat: 23.71, lon: 90.406, source: "simulated" });
  });
});
