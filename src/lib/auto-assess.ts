// AI-3b: the automatic assessment that runs after a report is saved. Server only.
//
// Owns: running the assessment for one saved report (scheduled by POST /api/submit after its response is sent), the
// bounded catch-up of reports whose assessment was missed (a crash, a throttle, a closed tab), and the one place that
// says what state a report's assessment is in: pending, ok or unavailable.
// Must not: throw, change the report or its state, call the provider for a report that already has a good assessment
// (assessments.ts guarantees once per report version), or store anything that failed validation.
// To extend: a new failure kind goes through assessReport's result and lands here as "unavailable" with a code.

// When no assessment could be stored at all (AI off, throttled, an error), the report's history says so, once.
function noteAssessmentUnavailable(db: Database.Database, reportId: string, reason: string): void {
  db.transaction(() => {
    const seen = db.prepare("select 1 from events where report_id = ? and incident_id is null and type in ('assessment_generated', 'assessment_unavailable') limit 1").get(reportId);
    if (!seen) recordReportEvent(db, SYSTEM, reportId, "assessment_unavailable", reason);
  })();
}

import type Database from "better-sqlite3";
import { runAfterResponse } from "./after-response";
import { getProvider } from "./ai";
import { unavailableAssessment, type IncidentAssessment } from "./assessment";
import * as assessments from "./assessments";
import { getAssessment, MAX_TOTAL_ATTEMPTS, REPORT_VERSION, type AssessDeps, type AssessResult, type StoredAssessment } from "./assessments";
import { getDb } from "./db";
import { errorCode } from "./http";
import { SYSTEM } from "./access";
import { recordReportEvent } from "./incidents";

export const DEFAULT_SWEEP = 2; // other missed reports one run may complete, so a backlog heals without a burst

export type AutoDeps = AssessDeps & { sweep?: number };
export type AutoResult = { kind: AssessResult["kind"] | "error" };

export type AssessmentState =
  | { status: "not_found" }
  | { status: "pending" }
  | { status: "ok"; stored: StoredAssessment }
  | { status: "unavailable"; failure_reason: string; assessment: IncidentAssessment; stored: StoredAssessment | null };

// The deps the submit route uses, from the server environment (the provider is chosen on the server only).
export function autoDepsFromEnv(env: Record<string, string | undefined>): AutoDeps {
  const choice = getProvider(env);
  const perMinute = Number(env.AI_MAX_PER_MINUTE);
  return {
    provider: choice.provider,
    reason: choice.reason,
    maxPerMinute: Number.isInteger(perMinute) && perMinute > 0 ? perMinute : undefined,
    sweep: DEFAULT_SWEEP,
  };
}

// POST /api/report and /api/submit: after a report is saved (or repeated), its assessment runs once the response is out,
// unless a good one is stored already. Returns the assessment's state at the time of the request.
export function scheduleAssessment(db: Database.Database, reportId: string): AssessmentState["status"] {
  const state = assessmentState(db, reportId).status;
  if (state !== "ok") {
    const deps = autoDepsFromEnv(process.env);
    runAfterResponse(() => autoAssess(getDb(), reportId, deps)); // getDb() again: the task outlives the request
  }
  return state;
}

async function assessOne(db: Database.Database, reportId: string, deps: AssessDeps): Promise<AutoResult> {
  try {
    const r = await assessments.assessReport(db, reportId, deps);
    // A stored result (ok or unavailable) already wrote its timeline events in the same transaction.
    if (r.kind === "not_configured") noteAssessmentUnavailable(db, reportId, r.reason);
    if (r.kind === "rate_limited") noteAssessmentUnavailable(db, reportId, "rate_limited");
    return { kind: r.kind };
  } catch (err) {
    console.error(`[quakeshield] auto-assess ${errorCode(err)}`);
    try {
      noteAssessmentUnavailable(db, reportId, "assessment_error");
    } catch {
      // the report is saved either way; the catch-up will try again later
    }
    return { kind: "error" };
  }
}

// Runs the assessment for one saved report, then completes up to `sweep` other missed reports. Never throws.
export async function autoAssess(db: Database.Database, reportId: string, deps: AutoDeps): Promise<AutoResult> {
  const own = await assessOne(db, reportId, deps);
  const sweep = deps.sweep ?? DEFAULT_SWEEP;
  if (!deps.provider || sweep <= 0 || own.kind === "rate_limited") return own;
  let others: string[] = [];
  try {
    others = pendingReportIds(db, sweep + 1).filter((id) => id !== reportId).slice(0, sweep);
  } catch (err) {
    console.error(`[quakeshield] auto-assess sweep ${errorCode(err)}`);
  }
  for (const id of others) {
    const r = await assessOne(db, id, deps);
    if (r.kind === "rate_limited") break;
  }
  return own;
}

// S5 (review finding 27): after a restart nothing else would assess reports saved before it, so the server runs this
// once at startup. Bounded by `limit`; the throttle and the attempt cap still apply; never throws.
export async function sweepPending(db: Database.Database, deps: AssessDeps, limit: number): Promise<{ attempted: number; stored: number }> {
  if (!deps.provider) return { attempted: 0, stored: 0 };
  let ids: string[] = [];
  try {
    ids = pendingReportIds(db, limit);
  } catch (err) {
    console.error(`[quakeshield] startup sweep ${errorCode(err)}`);
    return { attempted: 0, stored: 0 };
  }
  let stored = 0;
  for (const id of ids) {
    const r = await assessOne(db, id, deps);
    if (r.kind === "stored") stored++;
    if (r.kind === "rate_limited") return { attempted: ids.indexOf(id) + 1, stored };
  }
  return { attempted: ids.length, stored };
}

// The startup sweep runs only with the local mock. A real provider would receive a backlog of citizen reports (and their
// neighbours' text) at every restart without any request; whether and how that is allowed is decided in S9 together with
// the synthetic-data-only rule (Product Direction v2 §2, PDPA s.29).
export function startupSweepAllowed(deps: Pick<AssessDeps, "provider">): boolean {
  return deps.provider?.name === "mock";
}

// Reports that still need an assessment: none stored yet, or a stored "unavailable" with attempts left. Newest first.
export function pendingReportIds(db: Database.Database, limit: number): string[] {
  const rows = db
    .prepare(
      `select r.id from reports r
       left join assessments a on a.report_id = r.id and a.report_version = ?
       where a.report_id is null or (a.status != 'ok' and a.attempts_total < ?)
       order by r.received_at desc, r.rowid desc limit ?`,
    )
    .all(REPORT_VERSION, MAX_TOTAL_ATTEMPTS, limit) as { id: string }[];
  return rows.map((r) => r.id);
}

// What the UI may say about a report's assessment. "pending" means saved and not attempted yet; it is never shown as
// a result. An attempt that stored nothing (AI off, throttled, an error) is "unavailable" with its code.
export function assessmentState(db: Database.Database, reportId: string): AssessmentState {
  const exists = db.prepare("select 1 from reports where id = ?").get(reportId);
  if (!exists) return { status: "not_found" };
  const stored = getAssessment(db, reportId);
  if (stored?.status === "ok") return { status: "ok", stored };
  if (stored) return { status: "unavailable", failure_reason: stored.failure_reason ?? "unavailable", assessment: stored.assessment, stored };
  const ev = db
    .prepare("select note from events where report_id = ? and incident_id is null and type = 'assessment_unavailable' order by id desc limit 1")
    .get(reportId) as { note: string | null } | undefined;
  if (ev) return { status: "unavailable", failure_reason: ev.note ?? "unavailable", assessment: unavailableAssessment(), stored: null };
  return { status: "pending" };
}
