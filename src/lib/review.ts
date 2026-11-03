// Review status and the append-only incident timeline (schema 6). Server only.
//
// Owns: the review status of a report, the event types that can happen to it, which transitions are allowed, and the
// one function that writes the timeline (appendEvent). Every event and its status change are ONE transaction.
// Must not: touch the report's own fields, its authoritative state (state.ts / reports.ts), or the stored AI assessment.
// The original report, the assessment and every earlier event are preserved; a later event adds to the story, it never
// rewrites it (the database refuses UPDATE and DELETE on incident_events).
// To extend: add a type to EVENT_TYPES, give it a row in EVENT_RULES, and extend review.test.ts and the CHECK in db.ts.

import type Database from "better-sqlite3";

// submitted -> assessment generated -> human review pending -> human reviewed -> action noted -> closed
export const REVIEW_STATUSES = ["submitted", "assessment_generated", "review_pending", "human_reviewed", "action_noted", "closed"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const EVENT_TYPES = ["submitted", "assessment_generated", "assessment_unavailable", "review_pending", "human_reviewed", "note_added", "action_noted", "closed"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const NOTE_MAX = 1000;
export const ACTOR_MAX = 60;

export class ReviewError extends Error {
  constructor(
    readonly code: "not_found" | "illegal_transition" | "invalid",
    message: string,
  ) {
    super(message);
    this.name = "ReviewError";
  }
}

export type IncidentEvent = { id: number; incident_id: string; type: EventType; actor: string; note: string | null; created_at: string };
export type EventInput = { incident_id: string; type: EventType; actor: string; note?: string | null; at?: string };

const rank = (s: ReviewStatus) => REVIEW_STATUSES.indexOf(s);

// For each event: the status it moves the report to (null = none), whether a human writes it, which statuses it is
// allowed from (human events only; system events never fail, they just do not move a status backwards) and whether it
// needs words.
type Rule = { to: ReviewStatus | null; human: boolean; from?: readonly ReviewStatus[]; needsNote?: boolean };
const EVENT_RULES: Record<EventType, Rule> = {
  submitted: { to: null, human: false },
  assessment_generated: { to: "assessment_generated", human: false },
  assessment_unavailable: { to: null, human: false },
  review_pending: { to: "review_pending", human: false },
  // A person may review before the AI has answered, or when the AI is off, so this is allowed from any open status.
  human_reviewed: { to: "human_reviewed", human: true, from: ["submitted", "assessment_generated", "review_pending"] },
  note_added: { to: null, human: true, from: ["submitted", "assessment_generated", "review_pending", "human_reviewed", "action_noted"], needsNote: true },
  action_noted: { to: "action_noted", human: true, from: ["human_reviewed", "action_noted"], needsNote: true },
  closed: { to: "closed", human: true, from: ["human_reviewed", "action_noted"], needsNote: true },
};

export function getReviewStatus(db: Database.Database, incidentId: string): ReviewStatus | null {
  const row = db.prepare("select review_status s from reports where id = ?").get(incidentId) as { s: ReviewStatus } | undefined;
  return row ? row.s : null;
}

export function listEvents(db: Database.Database, incidentId: string): IncidentEvent[] {
  return db.prepare("select id, incident_id, type, actor, note, created_at from incident_events where incident_id = ? order by id").all(incidentId) as IncidentEvent[];
}

function insertRaw(db: Database.Database, e: Required<Pick<EventInput, "incident_id" | "type" | "actor">> & { note: string | null; at: string }): void {
  db.prepare("insert into incident_events (incident_id, type, actor, note, created_at) values (?, ?, ?, ?, ?)").run(e.incident_id, e.type, e.actor, e.note, e.at);
}

// Appends one event and applies its status change, atomically. Returns the new event id, or null when a system event
// would only restate an earlier status (nothing is written, nothing moves backwards).
export function appendEvent(db: Database.Database, input: EventInput): number | null {
  return db.transaction((): number | null => {
    const rule = Object.hasOwn(EVENT_RULES, input.type) ? EVENT_RULES[input.type] : undefined;
    if (!rule) throw new ReviewError("invalid", `unknown event type: ${String(input.type)}`);
    const actor = typeof input.actor === "string" ? input.actor.trim() : "";
    if (actor === "" || [...actor].length > ACTOR_MAX) throw new ReviewError("invalid", `actor: 1 to ${ACTOR_MAX} characters`);
    const note = input.note === undefined || input.note === null ? null : input.note.trim();
    if (note !== null && [...note].length > NOTE_MAX) throw new ReviewError("invalid", `note: at most ${NOTE_MAX} characters`);
    if (rule.needsNote && (note === null || note === "")) throw new ReviewError("invalid", "note: required for this action");
    const current = getReviewStatus(db, input.incident_id);
    if (current === null) throw new ReviewError("not_found", "no report with that id");

    if (rule.human && !rule.from!.includes(current)) {
      throw new ReviewError("illegal_transition", `${input.type} is not allowed while the review status is ${current}`);
    }
    // A system event that would not move the status forward adds nothing, except a late assessment result, which is
    // history worth keeping even though the status stays where it is.
    const forward = rule.to !== null && rank(rule.to) > rank(current);
    if (!rule.human && rule.to !== null && !forward && input.type === "review_pending") return null;

    const at = input.at ?? new Date().toISOString();
    insertRaw(db, { incident_id: input.incident_id, type: input.type, actor, note: note === "" ? null : note, at });
    const id = (db.prepare("select last_insert_rowid() id").get() as { id: number }).id;
    if (forward) db.prepare("update reports set review_status = ? where id = ?").run(rule.to, input.incident_id);
    return id;
  })();
}

// When no assessment could be made at all (AI off, throttled, or an error before one was stored), the timeline still says
// so and a human is still asked to review. Once per report: a second call adds nothing.
export function noteAssessmentUnavailable(db: Database.Database, incidentId: string, reason: string): void {
  db.transaction(() => {
    const seen = db.prepare("select 1 from incident_events where incident_id = ? and type in ('assessment_generated', 'assessment_unavailable') limit 1").get(incidentId);
    if (seen) return;
    appendEvent(db, { incident_id: incidentId, type: "assessment_unavailable", actor: "system", note: reason });
    appendEvent(db, { incident_id: incidentId, type: "review_pending", actor: "system" });
  })();
}

// Used by the 5 -> 6 migration: builds the timeline of reports that already existed from what is stored, with the real
// times, marked as written by the migration. Never overwrites a report that already has events.
export function backfillTimeline(db: Database.Database): void {
  const note = "backfilled by the schema 6 migration";
  const reports = db.prepare("select id, received_at from reports where not exists (select 1 from incident_events e where e.incident_id = reports.id) order by rowid").all() as { id: string; received_at: string }[];
  for (const r of reports) {
    insertRaw(db, { incident_id: r.id, type: "submitted", actor: "system", note, at: r.received_at });
    const a = db.prepare("select status, assessed_at from assessments where report_id = ? and report_version = 1").get(r.id) as { status: "ok" | "unavailable"; assessed_at: string } | undefined;
    if (!a) continue;
    insertRaw(db, { incident_id: r.id, type: a.status === "ok" ? "assessment_generated" : "assessment_unavailable", actor: "system", note, at: a.assessed_at });
    insertRaw(db, { incident_id: r.id, type: "review_pending", actor: "system", note, at: a.assessed_at });
    db.prepare("update reports set review_status = 'review_pending' where id = ?").run(r.id);
  }
}
