// S6 (plan v8; SPEC §2 mission transitions): rescue missions with simulated teams. Server only.
//
// Owns: teams (simulated in the demo), requesting a mission, the mission lifecycle, who may take each step, rescued counts
// as the mission's own reported outcome, and each team's view of its missions.
// Rules: every write takes an Actor and checks it here (N1). A coordinator requests, approves completion and aborts (with
// a reason). The field steps are taken by a responder of the ASSIGNED team (checked here, not hidden in a page) or recorded
// by a coordinator under their own name. Every change states the status it expects; a stale view is a conflict. History
// (mission_updates) is append-only (N2). Completing a mission never resolves its incident; that stays a coordinator's
// decision in incidents.ts. Nothing here is a real dispatch: teams and positions are simulated.
// Must not: change reports, the incident's status beyond "in_response" on request and back when the last mission is
// aborted (S8, through incidents.ts), or any count reports gave.

import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { Actor } from "./access";
import { IncidentError, leaveResponseIfAllAborted, markInResponse, missionUpdates } from "./incidents";

export { IncidentError as MissionError };

export const MISSION_STATUSES = ["requested", "acknowledged", "en_route", "on_site", "completion_reported", "completed", "aborted"] as const;
export type MissionStatus = (typeof MISSION_STATUSES)[number];

// The only forward moves. Any non-final status may also be aborted (coordinator, with a reason).
const NEXT: Partial<Record<MissionStatus, MissionStatus>> = {
  requested: "acknowledged",
  acknowledged: "en_route",
  en_route: "on_site",
  on_site: "completion_reported",
  completion_reported: "completed",
};
const FINAL = new Set<MissionStatus>(["completed", "aborted"]);
const COORDINATOR_ONLY = new Set<MissionStatus>(["completed", "aborted"]);
const NOTE_MAX = 1000;
const BRIEF_MAX = 500;
const RESCUED_MAX = 10000;

type MissionRow = { id: string; incident_id: string; team: string; status: MissionStatus; brief: string; created_at: string; updated_at: string };

const forbidden = (why: string) => new IncidentError("forbidden", why);

function person(actor: Actor | undefined) {
  if (actor && (actor.kind === "coordinator" || actor.kind === "field_responder")) return actor;
  throw forbidden("only signed-in coordinators and field responders work with missions");
}

// ---- teams ----------------------------------------------------------------------------------------------------

export type TeamBase = { lat: number; lon: number; label: string };

// Seed and test helper: makes sure a simulated team exists. Idempotent. S8: a base, if given, is set when the team has
// none yet; a base already set is never moved.
export function ensureTeam(db: Database.Database, t: { name: string; organisation: string; capabilities: string; base?: TeamBase }): void {
  db.prepare("insert or ignore into teams (name, organisation, capabilities) values (?, ?, ?)").run(t.name, t.organisation, t.capabilities);
  if (t.base) db.prepare("update teams set base_lat = ?, base_lon = ?, base_label = ? where name = ? and base_lat is null").run(t.base.lat, t.base.lon, t.base.label, t.name);
}

export function listTeams(db: Database.Database, actor: Actor): { name: string; organisation: string; capabilities: string; simulated: true; active_missions: number; base: TeamBase | null }[] {
  if (!actor || actor.kind !== "coordinator") throw forbidden("only a coordinator assigns teams");
  const rows = db
    .prepare(
      `select t.name, t.organisation, t.capabilities, t.base_lat, t.base_lon, t.base_label,
         (select count(*) from missions m where m.team = t.name and m.status not in ('completed', 'aborted')) as active_missions
       from teams t order by t.name`,
    )
    .all() as { name: string; organisation: string; capabilities: string; active_missions: number; base_lat: number | null; base_lon: number | null; base_label: string | null }[];
  return rows.map(({ base_lat, base_lon, base_label, ...r }) => ({
    ...r,
    simulated: true,
    base: base_lat !== null && base_lon !== null ? { lat: base_lat, lon: base_lon, label: base_label ?? "" } : null,
  }));
}

// ---- writes -------------------------------------------------------------------------------------------------------

function writeUpdate(db: Database.Database, actor: Actor & { userId: string; username: string; organisation: string }, missionId: string, from: MissionStatus | null, to: MissionStatus, rescued: number | null, note: string | null, at: string) {
  db.prepare("insert into mission_updates (mission_id, from_status, to_status, rescued, note, user_id, username, organisation, at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    missionId, from, to, rescued, note, actor.userId, actor.username, actor.organisation, at,
  );
}

// A coordinator requests one simulated team for one incident. The incident goes to in_response (recorded), in the same
// transaction. Allowed on an open, verified or in_response incident: a rescue is never delayed for verification.
export function requestMission(db: Database.Database, actor: Actor, input: { incidentId: string; team: string; brief: string }): string {
  if (!actor || actor.kind !== "coordinator") throw forbidden("only a coordinator requests a team");
  const brief = (input.brief ?? "").trim();
  if (brief === "" || [...brief].length > BRIEF_MAX) throw new IncidentError("invalid", `brief: 1 to ${BRIEF_MAX} characters`);
  // .immediate(): take the write lock up front, so a second process gets a clean conflict, not a busy snapshot (503).
  return db.transaction((): string => {
    if (!db.prepare("select 1 from teams where name = ?").get(input.team)) throw new IncidentError("not_found", "no team with that name");
    const at = new Date().toISOString();
    markInResponse(db, actor, input.incidentId, at); // checks the incident exists and may take a mission
    const id = randomUUID();
    db.prepare(
      `insert into missions (id, incident_id, team, status, brief, requested_user_id, requested_username, requested_organisation, created_at, updated_at)
       values (?, ?, ?, 'requested', ?, ?, ?, ?, ?, ?)`,
    ).run(id, input.incidentId, input.team, brief, actor.userId, actor.username, actor.organisation, at, at);
    writeUpdate(db, actor, id, null, "requested", null, brief, at);
    return id;
  }).immediate();
}

// One step of the lifecycle. Checks, in order: who may act at all, the step's own rules (input), the team, then the
// mission's current status against what the caller saw (stale → conflict) and the allowed move.
export function updateMission(db: Database.Database, actor: Actor, input: { missionId: string; to: MissionStatus; expectedFrom: MissionStatus; rescued: number | null; note: string | null }): void {
  const who = person(actor);
  if (!(MISSION_STATUSES as readonly string[]).includes(input.to) || input.to === "requested") throw new IncidentError("invalid", "to: not a mission step");
  if (COORDINATOR_ONLY.has(input.to) && who.kind !== "coordinator") throw forbidden(`only a coordinator may set a mission to ${input.to}`);
  const note = (input.note ?? "").trim();
  if ([...note].length > NOTE_MAX) throw new IncidentError("invalid", `note: at most ${NOTE_MAX} characters`);
  if (input.to === "aborted" && note === "") throw new IncidentError("invalid", "a reason is required to abort");
  const hasCount = input.rescued !== null && input.rescued !== undefined;
  if (hasCount && input.to !== "completion_reported") throw new IncidentError("invalid", "a rescued count belongs to a completion report");
  if (input.to === "completion_reported" && (!hasCount || !Number.isInteger(input.rescued) || (input.rescued as number) < 0 || (input.rescued as number) > RESCUED_MAX)) {
    throw new IncidentError("invalid", `rescued: a completion report says how many, a whole number from 0 to ${RESCUED_MAX}`);
  }
  db.transaction(() => {
    const m = db.prepare("select * from missions where id = ?").get(input.missionId) as MissionRow | undefined;
    if (!m) throw new IncidentError("not_found", "no mission with that id");
    if (who.kind === "field_responder" && who.team !== m.team) throw forbidden("this mission belongs to another team");
    if (m.status !== input.expectedFrom) throw new IncidentError("conflict", `the mission is ${m.status} now; reload`);
    if (FINAL.has(m.status)) throw new IncidentError("conflict", `the mission is already ${m.status}`);
    const allowed = input.to === "aborted" || NEXT[m.status] === input.to;
    if (!allowed) throw new IncidentError("conflict", `${m.status} → ${input.to} is not a mission step`);
    const at = new Date().toISOString();
    const moved = db.prepare("update missions set status = ?, updated_at = ? where id = ? and status = ?").run(input.to, at, m.id, m.status);
    if (moved.changes !== 1) throw new IncidentError("conflict", "the mission changed while saving; reload");
    writeUpdate(db, who, m.id, m.status, input.to, input.rescued ?? null, note || null, at);
    db.prepare("update incidents set updated_at = ? where id = ?").run(at, m.incident_id); // the coordinator's list shows the change
    if (input.to === "aborted") leaveResponseIfAllAborted(db, who, m.incident_id, at); // S8: only a coordinator aborts
  }).immediate();
}

// ---- reads ----------------------------------------------------------------------------------------------------------

export type FieldMission = {
  id: string; team: string; status: MissionStatus; brief: string; simulated: true; created_at: string; updated_at: string;
  next: MissionStatus | null; // the next field step, if any (null when only a coordinator can act)
  incident: { id: string; status: string; reports: { note: string | null; lat: number; lon: number; people: string | null; situation: string | null; received_at: string }[] }; // reports empty once the mission is final
  updates: { from_status: string | null; to_status: string; rescued: number | null; note: string | null; username: string; organisation: string; at: string }[];
  // S8b: the team's last shared position, and the latest signal from a person at this incident (where they reported).
  position: { lat: number; lon: number; source: "gps" | "simulated"; at: string } | null;
  signal: { at: string; lat: number; lon: number } | null;
  base: TeamBase | null; // the team's own SIMULATED base, where the demo walk starts
};

// A coordinator sees every mission; a field responder only their own team's. The incident context is what a team needs
// on site (the reports' words, place and people bucket), never a device id, a name or AI output.
export function listMissions(db: Database.Database, actor: Actor): FieldMission[] {
  const who = person(actor);
  const rows = (
    who.kind === "coordinator"
      ? db.prepare("select * from missions order by (status in ('completed', 'aborted')), updated_at desc, rowid desc").all()
      : db.prepare("select * from missions where team = ? order by (status in ('completed', 'aborted')), updated_at desc, rowid desc").all(who.team)
  ) as MissionRow[];
  const incident = db.prepare("select id, status from incidents where id = ?");
  const reports = db.prepare(
    "select r.note, r.lat, r.lon, r.people, r.situation, r.received_at from report_links l join reports r on r.id = l.report_id where l.incident_id = ? order by r.received_at, r.rowid",
  );
  const position = db.prepare("select lat, lon, source, at from team_positions where mission_id = ? order by id desc limit 1");
  const signal = db.prepare("select s.at, r.lat, r.lon from signals s join reports r on r.id = s.report_id where s.mission_id = ? order by s.id desc limit 1");
  const baseOf = db.prepare("select base_lat as lat, base_lon as lon, base_label as label from teams where name = ? and base_lat is not null");
  return rows.map((m) => {
    const fieldNext = NEXT[m.status];
    return {
      id: m.id, team: m.team, status: m.status, brief: m.brief, simulated: true, created_at: m.created_at, updated_at: m.updated_at,
      next: fieldNext && !COORDINATOR_ONLY.has(fieldNext) ? fieldNext : null,
      // A finished mission keeps its history but no longer shows the team what is reported at the incident now.
      incident: { ...(incident.get(m.incident_id) as { id: string; status: string }), reports: FINAL.has(m.status) ? [] : (reports.all(m.incident_id) as FieldMission["incident"]["reports"]) },
      updates: missionUpdates(db, m.id),
      position: (position.get(m.id) as FieldMission["position"]) ?? null,
      signal: FINAL.has(m.status) ? null : ((signal.get(m.id) as FieldMission["signal"]) ?? null),
      base: (baseOf.get(m.team) as TeamBase | undefined) ?? null,
    };
  });
}
