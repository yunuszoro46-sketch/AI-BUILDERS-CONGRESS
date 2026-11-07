// S8b (owner, 7 Nov 2026; CLAUDE.md invariant 7 amendment): the citizen sees the team. Server only.
//
// Owns: a team's shared position while en route (recordPosition: the field phone's GPS or the SIMULATED demo walk), a
// citizen's signal to the team at their report (recordSignal), and what a citizen may see of the team assigned to their
// report's incident (citizenMission, the `mission` object of GET /api/status/:id).
// Rules: every write checks its Actor (N1). A citizen sees only the team's name (SIMULATED), its state, a straight-line
// distance and an estimated time, the team's position, and when the team last updated — nothing about other reports or
// citizens. Distance and time are estimates; the screen says so. Before the team is on its way there is nothing to show.
// Must not: change a mission's status (missions.ts does), or show a position for a mission that has ended.

import type Database from "better-sqlite3";
import type { Actor } from "./access";
import { distanceM } from "./areas";
import { IncidentError } from "./incidents";
import { teamShort, type CitizenMission } from "./team-view";

export const SPEED_M_PER_MIN = 75; // a team on foot or by rickshaw in Old Dhaka's lanes; an estimate only
export const SIGNAL_GAP_S = 10; // one stored signal per report per this many seconds
const ACTIVE = ["en_route", "on_site"]; // completion_reported is "complete" for the citizen (the team marked it so)

export const etaMinutes = (distanceM: number) => Math.max(1, Math.ceil(distanceM / SPEED_M_PER_MIN));

export type { CitizenMission } from "./team-view";
type TeamPosition = CitizenMission["team_position"] & {};

type MissionRow = { id: string; team: string; status: string; updated_at: string };

function latestPosition(db: Database.Database, missionId: string): (TeamPosition & { at: string }) | null {
  const p = db.prepare("select lat, lon, source, at from team_positions where mission_id = ? order by id desc limit 1").get(missionId) as (TeamPosition & { at: string }) | undefined;
  return p ?? null;
}

export function citizenMission(db: Database.Database, reportId: string): CitizenMission | null {
  const report = db.prepare("select r.lat, r.lon, l.incident_id from reports r join report_links l on l.report_id = r.id where r.id = ?").get(reportId) as { lat: number; lon: number; incident_id: string } | undefined;
  if (!report) return null;
  const missions = db.prepare("select id, team, status, updated_at from missions where incident_id = ? order by updated_at desc, rowid desc").all(report.incident_id) as MissionRow[];
  const active = missions.find((x) => ACTIVE.includes(x.status));
  if (active) {
    const pos = latestPosition(db, active.id);
    const base = db.prepare("select base_lat, base_lon from teams where name = ?").get(active.team) as { base_lat: number | null; base_lon: number | null } | undefined;
    const position: TeamPosition | null = pos ? { lat: pos.lat, lon: pos.lon, source: pos.source } : base?.base_lat != null && base.base_lon != null ? { lat: base.base_lat, lon: base.base_lon, source: "base" } : null;
    const onSite = active.status !== "en_route";
    const distance = position ? Math.round(distanceM(report.lat, report.lon, position.lat, position.lon)) : null;
    const updated = pos && Date.parse(pos.at) > Date.parse(active.updated_at) ? pos.at : active.updated_at;
    return {
      team: teamShort(active.team), simulated: true, state: onSite ? "on_site" : "en_route", updated_at: updated,
      distance_m: distance, distance_kind: distance === null ? null : "straight_line",
      eta_min: onSite || distance === null ? null : etaMinutes(distance), team_position: position,
    };
  }
  // A team requested or acknowledged but not yet on its way: nothing to show yet.
  if (missions.some((x) => !["completed", "aborted", "completion_reported"].includes(x.status))) return null;
  // The latest ended mission. "Stopped" only if the team had set off: otherwise the citizen was never told a team was coming.
  const setOff = db.prepare("select 1 from mission_updates where mission_id = ? and to_status = 'en_route' limit 1");
  const ended = missions.find((x) => x.status !== "aborted" || setOff.get(x.id));
  if (!ended) return null;
  const state = ended.status === "aborted" ? "aborted" : "completed";
  return { team: teamShort(ended.team), simulated: true, state, updated_at: ended.updated_at, distance_m: null, distance_kind: null, eta_min: null, team_position: null };
}

export function recordPosition(db: Database.Database, actor: Actor, input: { missionId: string; lat: number; lon: number; source: "gps" | "simulated" }): void {
  if (!actor || (actor.kind !== "coordinator" && actor.kind !== "field_responder")) throw new IncidentError("forbidden", "only the team or a coordinator shares a team's position");
  if (!Number.isFinite(input.lat) || !Number.isFinite(input.lon) || Math.abs(input.lat) > 90 || Math.abs(input.lon) > 180) throw new IncidentError("invalid", "lat/lon: a position on Earth");
  if (input.source !== "gps" && input.source !== "simulated") throw new IncidentError("invalid", "source: gps or simulated");
  db.transaction(() => {
    const m = db.prepare("select team, status from missions where id = ?").get(input.missionId) as { team: string; status: string } | undefined;
    if (!m) throw new IncidentError("not_found", "no mission with that id");
    if (actor.kind === "field_responder" && actor.team !== m.team) throw new IncidentError("forbidden", "this mission belongs to another team");
    if (m.status !== "en_route") throw new IncidentError("conflict", "a position is shared only while the team is en route");
    db.prepare("insert into team_positions (mission_id, lat, lon, source, user_id, username, at) values (?, ?, ?, ?, ?, ?, ?)").run(
      input.missionId, input.lat, input.lon, input.source, actor.userId, actor.username, new Date().toISOString(),
    );
  }).immediate();
}

// The citizen's own path only (POST /api/signal/:id, the report id is the key). Stored once per SIGNAL_GAP_S.
export function recordSignal(db: Database.Database, actor: Actor, reportId: string, now: Date): { stored: boolean; at: string } {
  if (!actor || actor.kind !== "citizen") throw new IncidentError("forbidden", "only the person who reported signals the team");
  return db.transaction(() => {
    const report = db.prepare("select l.incident_id from reports r join report_links l on l.report_id = r.id where r.id = ?").get(reportId) as { incident_id: string } | undefined;
    if (!report) throw new IncidentError("not_found", "no report with that id");
    const active = db.prepare(`select id from missions where incident_id = ? and status in ('en_route', 'on_site') order by updated_at desc, rowid desc limit 1`).get(report.incident_id) as { id: string } | undefined;
    if (!active) throw new IncidentError("conflict", "no team is on its way to this report");
    const last = db.prepare("select at from signals where report_id = ? order by id desc limit 1").get(reportId) as { at: string } | undefined;
    if (last && now.getTime() - Date.parse(last.at) < SIGNAL_GAP_S * 1000) return { stored: false, at: last.at };
    const at = now.toISOString();
    db.prepare("insert into signals (report_id, mission_id, at) values (?, ?, ?)").run(reportId, active.id, at);
    return { stored: true, at };
  }).immediate();
}
