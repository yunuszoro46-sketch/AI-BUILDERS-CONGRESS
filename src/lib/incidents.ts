// S2 (plan v7): incidents. Server only. SPEC §2, ADR 0001, GLOSSARY "Incident", "Link", "Merged Incident".
//
// Owns: opening one incident per new report, linking and unlinking reports, the incident lifecycle (transition table
// below), verification, the coordinator's priority, and the one append-only history (`events`) for incidents and
// reports. Every write takes an Actor and checks it here (N1); every write appends history and changes nothing that
// was already recorded (N2); every coordinator write states what it expects to find, and a stale request is a conflict.
// Must not: change a report row, delete or rewrite an event, decide anything for a coordinator, or let AI output
// write here (AI code never holds an Actor, N5). The report's delivery state stays with state.ts.
// To extend: a new status needs a row in TRANSITIONS, the CHECK in db.ts and a test in incidents.test.ts.

import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { Actor } from "./access";
import { REPORT_VERSION, type Priority } from "./assessment";
import { CONDITIONS, conditionOf, peopleView, PRIORITY_RANK, rangeLabel, rangeOf, suggestedPriority, type Condition, type ConditionView, type PeopleSource, type VerifiedCount } from "./people";

export const INCIDENT_STATUSES = ["open", "verified", "dismissed", "in_response", "resolved", "closed", "merged"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];
export const PRIORITIES = ["urgent", "high", "medium", "low"] as const;
export type IncidentPriority = (typeof PRIORITIES)[number];
export type EventType =
  | "report_received" | "assessment_generated" | "assessment_unavailable"
  | "incident_opened" | "report_linked_in" | "report_linked_out" | "merged" | "reopened"
  | "verified" | "status_changed" | "priority_set";
// What the history shows: every stored event type, plus verified counts, which live in their own table (S4).
export type TimelineType = EventType | "count_verified" | "suggestion_accepted" | "suggestion_rejected";

const NOTE_MAX = 1000;

export class IncidentError extends Error {
  constructor(
    readonly code: "forbidden" | "not_found" | "conflict" | "invalid",
    message: string,
  ) {
    super(message);
    this.name = "IncidentError";
  }
}

// What a coordinator may do by hand with setStatus. `verified` goes through verify() (it records what and how);
// `in_response` is set by requesting a mission (S6) and left again when its last mission is aborted (S8,
// leaveResponseIfAllAborted: back to open, or to verified without a new what/how record); `open` and `merged` are
// otherwise set by the system only.
const MANUAL: Record<string, readonly IncidentStatus[]> = {
  dismissed: ["open", "verified"],
  resolved: ["in_response"],
  closed: ["resolved", "dismissed"],
};
const NEEDS_NOTE = new Set(["dismissed"]);
// A report linked into one of these reopens it: a new report must never be lost inside a finished incident.
const REOPEN_FROM = new Set<IncidentStatus>(["dismissed", "resolved", "closed"]);

// ---- history --------------------------------------------------------------------------------------------------

type EventInput = { incidentId?: string | null; reportId?: string | null; type: EventType; actor: Actor; from?: string | null; to?: string | null; note?: string | null; at: string };

function who(actor: Actor) {
  if (actor.kind === "coordinator" || actor.kind === "field_responder") return { user_id: actor.userId, username: actor.username, organisation: actor.organisation };
  return { user_id: null, username: null, organisation: null };
}

function record(db: Database.Database, e: EventInput): void {
  const w = who(e.actor);
  db.prepare(
    `insert into events (incident_id, report_id, type, actor_kind, user_id, username, organisation, from_value, to_value, note, at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(e.incidentId ?? null, e.reportId ?? null, e.type, e.actor.kind, w.user_id, w.username, w.organisation, e.from ?? null, e.to ?? null, e.note ?? null, e.at);
}

// For the system writers (the report save, the after-save assessment): an event that belongs to the report and follows
// it through links. Only SYSTEM or CITIZEN may write these; a person's action is always an incident event.
export function recordReportEvent(db: Database.Database, actor: Actor, reportId: string, type: "report_received" | "assessment_generated" | "assessment_unavailable", note: string | null, at = new Date().toISOString()): void {
  if (actor.kind !== "system" && actor.kind !== "citizen") throw new IncidentError("forbidden", "report events are written by the system");
  record(db, { reportId, type, actor, note, at });
}

// A coordinator changed a report's delivery state (acknowledged / confirmed / cleared, through state.ts). Recorded on the
// report's current incident with the coordinator's name, so the history says who did it (report_events keeps the state
// audit itself). Called inside the caller's transaction.
export function recordReportStateChange(db: Database.Database, actor: Actor, reportId: string, from: string, to: string, note: string | null, at: string): void {
  const coord = requireCoordinator(actor);
  const incidentId = incidentOf(db, reportId);
  record(db, { incidentId, reportId, type: "status_changed", actor: coord, from: `report ${from}`, to: `report ${to}`, note, at });
}

// ---- reads -----------------------------------------------------------------------------------------------------

type IncidentRow = { id: string; status: IncidentStatus; priority: IncidentPriority | null; reopened: number; created_at: string; updated_at: string };
const requireCoordinator = (actor: Actor | undefined) => {
  if (!actor || actor.kind !== "coordinator") throw new IncidentError("forbidden", "only a coordinator may do this");
  return actor;
};
function loadIncident(db: Database.Database, id: string): IncidentRow {
  const row = db.prepare("select * from incidents where id = ?").get(id) as IncidentRow | undefined;
  if (!row) throw new IncidentError("not_found", "no incident with that id");
  return row;
}

export function incidentOf(db: Database.Database, reportId: string): string | null {
  const row = db.prepare("select incident_id from report_links where report_id = ?").get(reportId) as { incident_id: string } | undefined;
  return row ? row.incident_id : null;
}

const reportCount = (db: Database.Database, incidentId: string) => (db.prepare("select count(*) c from report_links where incident_id = ?").get(incidentId) as { c: number }).c;

// ---- writes ----------------------------------------------------------------------------------------------------

// Called by the report save, inside its transaction. Idempotent: a report that already has an incident keeps it.
export function openIncidentForReport(db: Database.Database, actor: Actor, reportId: string, at: string): string {
  if (actor.kind !== "system") throw new IncidentError("forbidden", "only the system opens an incident for a new report");
  const existing = incidentOf(db, reportId);
  if (existing) return existing;
  const id = randomUUID();
  db.prepare("insert into incidents (id, status, created_at, updated_at) values (?, 'open', ?, ?)").run(id, at, at);
  db.prepare("insert into report_links (report_id, incident_id, linked_at) values (?, ?, ?)").run(reportId, id, at);
  record(db, { incidentId: id, reportId, type: "incident_opened", actor, to: "open", at });
  return id;
}

function setRow(db: Database.Database, id: string, status: IncidentStatus, at: string, reopened = 0) {
  db.prepare("update incidents set status = ?, reopened = ?, updated_at = ? where id = ?").run(status, reopened, at, id);
}

// Moves a report into another incident. The report's history follows it; an incident left with no reports becomes
// `merged` (kept, never deleted); a finished target reopens. `expectedFrom` is the incident the coordinator saw.
export function link(db: Database.Database, actor: Actor, input: { reportId: string; incidentId: string; expectedFrom: string }): void {
  const coord = requireCoordinator(actor);
  db.transaction(() => {
    const from = incidentOf(db, input.reportId);
    if (!from) throw new IncidentError("not_found", "no report with that id");
    const target = loadIncident(db, input.incidentId);
    if (from !== input.expectedFrom) throw new IncidentError("conflict", "the report has moved since you looked; reload");
    if (from === target.id) throw new IncidentError("conflict", "the report is already in that incident");
    if (target.status === "merged") throw new IncidentError("conflict", "that incident was merged into another one");
    // An incident about to be emptied must not take an official count (S4) or a mission (S6) with it into "merged",
    // where nobody looks.
    if (reportCount(db, from) === 1 && db.prepare("select 1 from people_counts where incident_id = ? limit 1").get(from)) {
      throw new IncidentError("conflict", "that report's incident has a verified count; record it on the other incident first, or keep them separate");
    }
    if (reportCount(db, from) === 1 && db.prepare("select 1 from missions where incident_id = ? limit 1").get(from)) {
      throw new IncidentError("conflict", "that report's incident has a mission; keep them separate");
    }
    const at = new Date().toISOString();
    db.prepare("update report_links set incident_id = ?, linked_at = ? where report_id = ?").run(target.id, at, input.reportId);
    record(db, { incidentId: from, reportId: input.reportId, type: "report_linked_out", actor: coord, from, to: target.id, at });
    record(db, { incidentId: target.id, reportId: input.reportId, type: "report_linked_in", actor: coord, from, to: target.id, at });
    if (reportCount(db, from) === 0) {
      const old = loadIncident(db, from);
      setRow(db, from, "merged", at);
      record(db, { incidentId: from, type: "merged", actor: { kind: "system" }, from: old.status, to: "merged", note: `all reports now in incident ${target.id}`, at });
    }
    if (REOPEN_FROM.has(target.status)) {
      setRow(db, target.id, "open", at, 1);
      record(db, { incidentId: target.id, reportId: input.reportId, type: "reopened", actor: { kind: "system" }, from: target.status, to: "open", note: "a new report was linked to it", at });
    } else {
      db.prepare("update incidents set updated_at = ? where id = ?").run(at, target.id);
    }
  })();
}

// Takes a report out of its incident into a NEW open incident. The old incident keeps its history and its other
// reports. Refused for the only report (that would leave an empty incident behind for nothing).
export function unlink(db: Database.Database, actor: Actor, input: { reportId: string; expectedIncident: string }): string {
  const coord = requireCoordinator(actor);
  return db.transaction((): string => {
    const from = incidentOf(db, input.reportId);
    if (!from) throw new IncidentError("not_found", "no report with that id");
    if (from !== input.expectedIncident) throw new IncidentError("conflict", "the report has moved since you looked; reload");
    if (reportCount(db, from) < 2) throw new IncidentError("conflict", "this is the incident's only report");
    const at = new Date().toISOString();
    const id = randomUUID();
    db.prepare("insert into incidents (id, status, created_at, updated_at) values (?, 'open', ?, ?)").run(id, at, at);
    db.prepare("update report_links set incident_id = ?, linked_at = ? where report_id = ?").run(id, at, input.reportId);
    record(db, { incidentId: from, reportId: input.reportId, type: "report_linked_out", actor: coord, from, to: id, at });
    record(db, { incidentId: id, reportId: input.reportId, type: "incident_opened", actor: coord, to: "open", note: `split from incident ${from}`, at });
    record(db, { incidentId: id, reportId: input.reportId, type: "report_linked_in", actor: coord, from, to: id, at });
    db.prepare("update incidents set updated_at = ? where id = ?").run(at, from);
    return id;
  })();
}

const cleanNote = (note: string | null | undefined): string => {
  const n = (note ?? "").trim();
  if ([...n].length > NOTE_MAX) throw new IncidentError("invalid", `note: at most ${NOTE_MAX} characters`);
  return n;
};

export function verify(db: Database.Database, actor: Actor, input: { incidentId: string; expectedFrom: IncidentStatus; what: string; how: string }): void {
  const coord = requireCoordinator(actor);
  const what = cleanNote(input.what);
  const how = cleanNote(input.how);
  if (!what || !how) throw new IncidentError("invalid", "what was verified and how: both required");
  db.transaction(() => {
    const row = loadIncident(db, input.incidentId);
    if (row.status !== input.expectedFrom) throw new IncidentError("conflict", `the incident is ${row.status} now; reload`);
    if (row.status !== "open") throw new IncidentError("conflict", `an incident that is ${row.status} cannot be verified`);
    const at = new Date().toISOString();
    setRow(db, row.id, "verified", at);
    record(db, { incidentId: row.id, type: "verified", actor: coord, from: "open", to: "verified", note: `${what} — how: ${how}`, at });
  })();
}

export function setStatus(db: Database.Database, actor: Actor, input: { incidentId: string; to: IncidentStatus; expectedFrom: IncidentStatus; note: string | null }): void {
  const coord = requireCoordinator(actor);
  const allowedFrom = Object.hasOwn(MANUAL, input.to) ? MANUAL[input.to] : null;
  if (!allowedFrom) throw new IncidentError("conflict", `${String(input.to)} is not set by hand`);
  const note = cleanNote(input.note);
  if (NEEDS_NOTE.has(input.to) && !note) throw new IncidentError("invalid", "a reason is required");
  db.transaction(() => {
    const row = loadIncident(db, input.incidentId);
    if (row.status !== input.expectedFrom) throw new IncidentError("conflict", `the incident is ${row.status} now; reload`);
    if (!allowedFrom.includes(row.status)) throw new IncidentError("conflict", `${row.status} → ${input.to} is not allowed`);
    // S6: never leave a team working on a resolved incident. Complete or abort its missions first.
    if (input.to === "resolved" && db.prepare("select 1 from missions where incident_id = ? and status not in ('completed', 'aborted') limit 1").get(row.id)) {
      throw new IncidentError("conflict", "a mission is still active; complete or abort it first");
    }
    const at = new Date().toISOString();
    setRow(db, row.id, input.to, at);
    record(db, { incidentId: row.id, type: "status_changed", actor: coord, from: row.status, to: input.to, note: note || null, at });
  })();
}

export function setPriority(db: Database.Database, actor: Actor, input: { incidentId: string; priority: IncidentPriority }): void {
  const coord = requireCoordinator(actor);
  if (!(PRIORITIES as readonly string[]).includes(input.priority)) throw new IncidentError("invalid", `priority: one of ${PRIORITIES.join(", ")}`);
  db.transaction(() => {
    const row = loadIncident(db, input.incidentId);
    if (row.status === "merged") throw new IncidentError("conflict", "that incident was merged into another one");
    if (row.priority === input.priority) return;
    const at = new Date().toISOString();
    db.prepare("update incidents set priority = ?, reopened = 0, updated_at = ? where id = ?").run(input.priority, at, row.id);
    record(db, { incidentId: row.id, type: "priority_set", actor: coord, from: row.priority, to: input.priority, at });
  })();
}

// S6: requesting a mission puts an open or verified incident in response, recorded under the same coordinator. Called by
// missions.ts inside its transaction. An incident already in response stays as it is.
export function markInResponse(db: Database.Database, actor: Actor, incidentId: string, at: string): void {
  const coord = requireCoordinator(actor);
  const row = loadIncident(db, incidentId);
  if (row.status === "in_response") return;
  if (row.status !== "open" && row.status !== "verified") throw new IncidentError("conflict", `a team cannot be requested for an incident that is ${row.status}`);
  setRow(db, row.id, "in_response", at);
  record(db, { incidentId: row.id, type: "status_changed", actor: coord, from: row.status, to: "in_response", note: "a team was requested", at });
}

// S8: the reverse of markInResponse. Called in the abort's transaction: once every mission of the incident is aborted,
// it goes back to the status it had when the team was requested (open or verified), recorded under the same
// coordinator. A completed mission keeps it in response: a team did the work, and resolving stays a coordinator's call.
export function leaveResponseIfAllAborted(db: Database.Database, actor: Actor, incidentId: string, at: string): void {
  const coord = requireCoordinator(actor);
  const row = loadIncident(db, incidentId);
  if (row.status !== "in_response") return;
  if (db.prepare("select 1 from missions where incident_id = ? and status != 'aborted' limit 1").get(row.id)) return;
  const before = db
    .prepare("select from_value from events where incident_id = ? and type = 'status_changed' and to_value = 'in_response' order by id desc limit 1")
    .get(row.id) as { from_value: string | null } | undefined;
  const to: IncidentStatus = before?.from_value === "verified" ? "verified" : "open";
  setRow(db, row.id, to, at);
  record(db, { incidentId: row.id, type: "status_changed", actor: coord, from: "in_response", to, note: "every mission was aborted", at });
}

// S4: a coordinator records the official count for one condition. It never replaces or edits what reports said: those
// stay beside it. Append-only: a correction is a new row, the latest is shown, all are history.
const COUNT_MAX = 100000;
export function recordVerifiedCount(db: Database.Database, actor: Actor, input: { incidentId: string; condition: Condition; min: number; max: number | null; note: string | null }): void {
  const coord = requireCoordinator(actor);
  if (!(CONDITIONS as readonly string[]).includes(input.condition)) throw new IncidentError("invalid", `condition: one of ${CONDITIONS.join(", ")}`);
  const whole = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= COUNT_MAX;
  if (!whole(input.min)) throw new IncidentError("invalid", `min: a whole number from 0 to ${COUNT_MAX}`);
  if (input.max !== null && (!whole(input.max) || input.max < input.min)) throw new IncidentError("invalid", "max: empty (\"or more\") or a whole number not below min");
  if (input.min === 0 && input.max === null) throw new IncidentError("invalid", "\"0 or more\" says nothing; give a number or a range");
  const note = cleanNote(input.note);
  db.transaction(() => {
    const row = loadIncident(db, input.incidentId);
    if (row.status === "merged") throw new IncidentError("conflict", "that incident was merged into another one");
    const at = new Date().toISOString();
    db.prepare("insert into people_counts (incident_id, condition, min, max, note, user_id, username, organisation, at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      row.id, input.condition, input.min, input.max, note || null, coord.userId, coord.username, coord.organisation, at,
    );
    db.prepare("update incidents set reopened = 0, updated_at = ? where id = ?").run(at, row.id);
  })();
}

// ---- S5: AI suggestions --------------------------------------------------------------------------------------------

export type Suggestion = {
  id: number; kind: "link" | "priority"; report_id: string; target_report_id: string | null; target_incident_id: string | null; value: IncidentPriority | null;
  provider: string; model: string; prompt_version: string; created_at: string;
  decision: "accepted" | "rejected" | null; decided_username: string | null; decided_organisation: string | null; decided_at: string | null; note: string | null;
  moot: boolean; // a link whose reports are already in the same incident
};
type SuggestionRow = Omit<Suggestion, "target_incident_id" | "moot"> & { decided_user_id: string | null };

// Called by the assessment store (the system writer) in the same transaction as a stored assessment. AI output becomes
// suggestions only; nothing here links, sets priority or changes status (N5).
export function recordAiSuggestions(db: Database.Database, actor: Actor, input: { reportId: string; related: string[]; priority: Priority; provider: string; model: string; promptVersion: string; at: string }): void {
  if (actor.kind !== "system") throw new IncidentError("forbidden", "only the system records AI suggestions");
  const insert = db.prepare(
    "insert or ignore into suggestions (kind, report_id, target_report_id, value, provider, model, prompt_version, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)",
  );
  for (const target of input.related) insert.run("link", input.reportId, target, null, input.provider, input.model, input.promptVersion, input.at);
  if (input.priority !== "unknown") insert.run("priority", input.reportId, null, input.priority, input.provider, input.model, input.promptVersion, input.at);
}

// A coordinator accepts or rejects one suggestion, once. Accepting runs the normal write under the coordinator's own
// Actor, with all its rules (link: brings the related report into this report's incident; priority: sets the
// official priority). The decision and the write share one transaction.
// expectedTargetIncident / expectedPriority: what the coordinator saw when deciding (where the other report was; the
// official priority). If either changed since, the decision is refused (409), like every other coordinator write.
export function decideSuggestion(db: Database.Database, actor: Actor, input: { suggestionId: number; decision: "accepted" | "rejected"; note: string | null; expectedTargetIncident?: string | null; expectedPriority?: IncidentPriority | null }): void {
  const coord = requireCoordinator(actor);
  if (input.decision !== "accepted" && input.decision !== "rejected") throw new IncidentError("invalid", "decision: accepted or rejected");
  const note = cleanNote(input.note);
  db.transaction(() => {
    const s = db.prepare("select * from suggestions where id = ?").get(input.suggestionId) as SuggestionRow | undefined;
    if (!s) throw new IncidentError("not_found", "no suggestion with that id");
    if (s.decision !== null) throw new IncidentError("conflict", `this suggestion was already ${s.decision}`);
    if (input.decision === "accepted") {
      const home = incidentOf(db, s.report_id);
      if (!home) throw new IncidentError("not_found", "the report has no incident");
      if (s.kind === "link") {
        if (input.expectedTargetIncident === undefined) throw new IncidentError("invalid", "expected_target_incident: required to accept a link");
        const from = incidentOf(db, s.target_report_id as string);
        if (!from) throw new IncidentError("not_found", "the related report has no incident");
        if (from === home) throw new IncidentError("conflict", "the two reports are already in the same incident");
        link(db, coord, { reportId: s.target_report_id as string, incidentId: home, expectedFrom: input.expectedTargetIncident ?? "" });
      } else {
        if (input.expectedPriority === undefined) throw new IncidentError("invalid", "expected_priority: required to accept a priority");
        const current = loadIncident(db, home).priority;
        if (current !== input.expectedPriority) throw new IncidentError("conflict", `the official priority is ${current ?? "not set"} now; reload`);
        setPriority(db, coord, { incidentId: home, priority: s.value as IncidentPriority });
      }
    }
    db.prepare("update suggestions set decision = ?, decided_user_id = ?, decided_username = ?, decided_organisation = ?, decided_at = ?, note = ? where id = ?").run(
      input.decision, coord.userId, coord.username, coord.organisation, new Date().toISOString(), note || null, s.id,
    );
  })();
}

function suggestionsOf(db: Database.Database, reports: IncidentReport[]): Suggestion[] {
  if (reports.length === 0) return [];
  const rows = db
    .prepare(`select * from suggestions where report_id in (${reports.map(() => "?").join(",")}) order by id`)
    .all(...reports.map((r) => r.id)) as SuggestionRow[];
  return rows.map(({ decided_user_id: _u, ...r }) => {
    void _u;
    const target_incident_id = r.target_report_id ? incidentOf(db, r.target_report_id) : null;
    const home = incidentOf(db, r.report_id);
    const moot = r.kind === "link" ? target_incident_id === home : home !== null && loadIncident(db, home).priority === r.value;
    return { ...r, target_incident_id, moot };
  });
}

// ---- views (coordinator only) -----------------------------------------------------------------------------------

export type TimelineEvent = { id: number; type: TimelineType; incident_id: string | null; report_id: string | null; actor_kind: Actor["kind"]; username: string | null; organisation: string | null; from_value: string | null; to_value: string | null; note: string | null; at: string };
export type IncidentSummary = { id: string; status: IncidentStatus; priority: IncidentPriority | null; ai_suggested_priority: IncidentPriority | null; reopened: boolean; created_at: string; updated_at: string; report_count: number };
// S8: the list also carries what the map and "Do this next" need (src/lib/board.ts), read from what exists.
export type ListedIncident = IncidentSummary & {
  reports: { id: string; note: string | null; received_at: string; lat: number; lon: number }[]; // positions feed the grid
  location: { lat: number; lon: number } | null; // the middle of its reports
  sources: number; // distinct reporting devices
  people_conflict: boolean; // reports disagree on a people count (never resolved by adding them up)
  pending_suggestions: number; // AI suggestions no coordinator has decided yet
  // on_site_at: the team's first "on site" (presence). observed_at: its latest field observation (a note with "on site" or
  // the completion report) or rescued count, the only thing that makes a grid cell field-assessed (owner, 7 Nov).
  missions: { id: string; team: string; status: string; on_site_at: string | null; observed_at: string | null }[];
  ai: { status: "ok" | "unavailable" | "pending"; confidence: number | null; uncertainty: string[] }; // the most urgent usable assessment
};
export type IncidentReport = { id: string; kind: "sos" | "hazard"; created_at: string; received_at: string; lat: number; lon: number; accuracy_m: number; note: string | null; situation: string | null; people: string | null; hazard_type: string | null; lang: "bn" | "en"; state: "received" | "acknowledged" | "confirmed" | "cleared" }; // delivery state (S7: /ops acknowledges)

// The AI's advisory priority for an incident (S4): the most urgent usable AI priority among the reports it holds now.
function aiSuggested(db: Database.Database, incidentId: string): IncidentPriority | null {
  const rows = db
    .prepare("select a.priority from report_links l join assessments a on a.report_id = l.report_id and a.report_version = ? where l.incident_id = ? and a.status = 'ok'")
    .all(REPORT_VERSION, incidentId) as { priority: Priority }[];
  return suggestedPriority(rows.map((r) => r.priority));
}

const summary = (db: Database.Database, r: IncidentRow, count: number): IncidentSummary => ({ id: r.id, status: r.status, priority: r.priority, ai_suggested_priority: aiSuggested(db, r.id), reopened: r.reopened === 1, created_at: r.created_at, updated_at: r.updated_at, report_count: count });

export type IncidentMission = {
  id: string; team: string; status: string; brief: string; simulated: true; requested_username: string; requested_organisation: string; created_at: string; updated_at: string;
  updates: { from_status: string | null; to_status: string; rescued: number | null; note: string | null; username: string; organisation: string; at: string }[];
};

// One mission's history, oldest first. Shared with missions.ts.
export function missionUpdates(db: Database.Database, missionId: string): IncidentMission["updates"] {
  return db.prepare("select from_status, to_status, rescued, note, username, organisation, at from mission_updates where mission_id = ? order by id").all(missionId) as IncidentMission["updates"];
}

// The incident's missions with their history (S6). Read here so the incident view needs no import of missions.ts.
export function missionsOfIncident(db: Database.Database, incidentId: string): IncidentMission[] {
  const missions = db
    .prepare("select id, team, status, brief, requested_username, requested_organisation, created_at, updated_at from missions where incident_id = ? order by created_at, rowid")
    .all(incidentId) as Omit<IncidentMission, "updates" | "simulated">[];
  return missions.map((m) => ({ ...m, simulated: true, updates: missionUpdates(db, m.id) }));
}

type PeopleRow = { condition: Condition; min: number; max: number | null; note: string | null; username: string; organisation: string; at: string; id: number };

// People counts for one incident: each report's own count (read from the report, so it cannot drift), and the
// coordinator-verified counts. Never totalled (people.ts).
function peopleOf(reports: IncidentReport[], verified: PeopleRow[], missions: IncidentMission[]): ConditionView[] {
  const sources: PeopleSource[] = reports
    .filter((r) => r.kind === "sos")
    .map((r): PeopleSource => ({ kind: "report", sourceId: r.id, condition: conditionOf(r.situation), ...rangeOf(r.people), at: r.received_at }));
  // S6: a team's reported rescue is its own source, from the mission's completion report; never added to the reports.
  for (const m of missions) {
    for (const u of m.updates) {
      if (u.rescued !== null) sources.push({ kind: "mission", condition: "rescued", team: m.team, mission_status: m.status, sourceId: m.id, min: u.rescued, max: u.rescued, at: u.at });
    }
  }
  const checks: VerifiedCount[] = verified.map((v) => ({ condition: v.condition, min: v.min, max: v.max, username: v.username, organisation: v.organisation, at: v.at, note: v.note }));
  return peopleView(sources, checks);
}

export function viewIncident(db: Database.Database, actor: Actor, incidentId: string): { incident: IncidentSummary; reports: IncidentReport[]; people: ConditionView[]; suggestions: Suggestion[]; missions: IncidentMission[]; timeline: TimelineEvent[] } {
  requireCoordinator(actor);
  const row = loadIncident(db, incidentId);
  const reports = db
    .prepare(
      `select r.id, r.kind, r.created_at, r.received_at, r.lat, r.lon, r.accuracy_m, r.note, r.situation, r.people, r.hazard_type, r.lang, r.state
       from report_links l join reports r on r.id = l.report_id where l.incident_id = ? order by r.received_at, r.rowid`,
    )
    .all(incidentId) as IncidentReport[];
  // The incident's own events, plus every report event of the reports it holds now (they follow the report).
  const timeline = db
    .prepare(
      `select id, type, incident_id, report_id, actor_kind, username, organisation, from_value, to_value, note, at from events
       where incident_id = ?
          or (incident_id is null and report_id in (select report_id from report_links where incident_id = ?))
       order by id`,
    )
    .all(incidentId, incidentId) as TimelineEvent[];
  const verified = db.prepare("select id, condition, min, max, note, username, organisation, at from people_counts where incident_id = ? order by id").all(incidentId) as PeopleRow[];
  // Verified counts are part of the history; they live in their own append-only table, so they are merged in by time.
  const counted: TimelineEvent[] = verified.map((v) => ({
    id: -v.id, type: "count_verified", incident_id: incidentId, report_id: null, actor_kind: "coordinator", username: v.username, organisation: v.organisation,
    from_value: v.condition, to_value: rangeLabel(v.min, v.max), note: v.note, at: v.at,
  }));
  const suggestions = suggestionsOf(db, reports);
  // Coordinator decisions on AI suggestions are history too (S5). Ids are offset so they never collide with counts.
  const decided: TimelineEvent[] = suggestions.filter((x) => x.decision !== null).map((x) => ({
    id: -(1_000_000_000 + x.id), type: x.decision === "accepted" ? "suggestion_accepted" : "suggestion_rejected", incident_id: incidentId, report_id: x.report_id,
    actor_kind: "coordinator", username: x.decided_username, organisation: x.decided_organisation,
    from_value: x.kind, to_value: x.kind === "link" ? x.target_report_id : x.value, note: x.note, at: x.decided_at as string,
  }));
  // By time; at the same millisecond, stored events first, then the side tables, each in its own insertion order (the
  // id sequences are unrelated, so a stored event is never ordered against a side-table row by id).
  const merged = [...timeline, ...counted, ...decided].sort((a, b) => a.at.localeCompare(b.at) || Number(a.id < 0) - Number(b.id < 0) || Math.abs(a.id) - Math.abs(b.id));
  const missions = missionsOfIncident(db, incidentId);
  return { incident: summary(db, row, reports.length), reports, people: peopleOf(reports, verified, missions), suggestions, missions, timeline: merged };
}

// The work list: every incident except merged ones. Reopened incidents first, then by the coordinator's priority, else
// the AI's suggestion (S4), then the most recently changed. An incident with neither priority comes last.
export function listIncidents(db: Database.Database, actor: Actor): ListedIncident[] {
  requireCoordinator(actor);
  const rows = db
    .prepare(
      `select i.*, (select count(*) from report_links l where l.incident_id = i.id) as report_count from incidents i
       where i.status != 'merged' order by i.reopened desc, i.updated_at desc, i.rowid desc`,
    )
    .all() as (IncidentRow & { report_count: number })[];
  const reportsOf = db.prepare(
    `select r.id, r.kind, r.created_at, r.received_at, r.lat, r.lon, r.accuracy_m, r.note, r.situation, r.people, r.hazard_type, r.lang, r.state, r.device_id
     from report_links l join reports r on r.id = l.report_id where l.incident_id = ? order by r.received_at, r.rowid`,
  );
  const missionsOf = db.prepare(
    `select m.id, m.team, m.status,
       (select min(u.at) from mission_updates u where u.mission_id = m.id and u.to_status = 'on_site') as on_site_at,
       (select max(u.at) from mission_updates u where u.mission_id = m.id and u.to_status in ('on_site', 'completion_reported')
          and (u.note is not null or u.rescued is not null)) as observed_at
     from missions m where m.incident_id = ? order by m.created_at, m.rowid`,
  );
  const assessed = db.prepare(
    `select a.status, a.incident_type, a.priority, a.confidence, a.uncertainty from report_links l join assessments a on a.report_id = l.report_id and a.report_version = ?
     where l.incident_id = ?`,
  );
  const rank = (i: IncidentSummary) => { const p = i.priority ?? i.ai_suggested_priority; return p ? PRIORITY_RANK[p] : -1; };
  const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
  const listed = rows.map((r): ListedIncident => {
    const reports = reportsOf.all(r.id) as (IncidentReport & { device_id: string })[];
    const assessments = assessed.all(REPORT_VERSION, r.id) as { status: "ok" | "unavailable"; incident_type: string; priority: Priority; confidence: number; uncertainty: string }[];
    // "unclassified" is the AI saying it cannot tell (invariant 6): never shown as an assessment with a confidence.
    const best = assessments.filter((a) => a.status === "ok" && a.incident_type !== "unclassified").sort((a, b) => PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] || b.confidence - a.confidence)[0];
    return {
      ...summary(db, r, r.report_count),
      reports: reports.map((x) => ({ id: x.id, note: x.note, received_at: x.received_at, lat: x.lat, lon: x.lon })),
      location: reports.length ? { lat: round6(reports.reduce((s, x) => s + x.lat, 0) / reports.length), lon: round6(reports.reduce((s, x) => s + x.lon, 0) / reports.length) } : null,
      sources: new Set(reports.map((x) => x.device_id)).size,
      people_conflict: peopleOf(reports, [], []).some((c) => c.conflict), // conflicts are among reports only (S4)
      pending_suggestions: suggestionsOf(db, reports).filter((s) => s.decision === null).length,
      missions: missionsOf.all(r.id) as ListedIncident["missions"],
      ai: best
        ? { status: "ok", confidence: best.confidence, uncertainty: JSON.parse(best.uncertainty) as string[] }
        : { status: assessments.length ? "unavailable" : "pending", confidence: null, uncertainty: [] },
    };
  });
  // Array.prototype.sort is stable: inside one rank the SQL order (reopened, most recently changed) is kept.
  return listed.sort((a, b) => Number(b.reopened) - Number(a.reopened) || rank(b) - rank(a));
}
