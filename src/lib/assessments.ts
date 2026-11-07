// Stores and serves AI assessments (AI-triage slice, task 3). Server only.
//
// Owns: loading the minimum a model may see for one report, calling the provider ONCE per report version, validating,
// persisting the result beside the report, and the demo throttle. An assessment is reused until the report changes.
// Must not: change a report, its state or its audit trail (those belong to reports.ts and state.ts), call a provider
// on a read, run the same report twice at once, keep trying forever, or store anything that failed validation.
// To extend: a changed report becomes a new report_version; nothing else here needs to change.

import type Database from "better-sqlite3";
import { REPORT_VERSION, unavailableAssessment, type AssessmentInput, type IncidentAssessment, type NearbyReport } from "./assessment";
import type { AiAssessmentProvider, RunDeps } from "./ai/provider";
import { runAssessment } from "./ai/provider";
import { SYSTEM } from "./access";
import { recordAiSuggestions, recordReportEvent } from "./incidents";
import { distanceM } from "./areas";

export { REPORT_VERSION } from "./assessment";
export const MAX_TOTAL_ATTEMPTS = 3; // provider attempts across calls for one report version, then stop
export const DEFAULT_MAX_PER_MINUTE = 20; // demo throttle on real provider calls
const NEARBY_RADIUS_M = 300;
const NEARBY_MAX = 5;
const NEARBY_SCAN = 200; // newest reports considered when looking for neighbours
const SUMMARY_MAX = 120;

export type StoredAssessment = {
  report_id: string;
  report_version: number;
  status: "ok" | "unavailable";
  assessment: IncidentAssessment;
  provider: string;
  model: string;
  prompt_version: string;
  failure_reason: string | null;
  attempts_total: number;
  latency_ms: number;
  created_at: string; // first attempt
  assessed_at: string; // latest attempt
};

type ReportRow = { id: string; kind: "sos" | "hazard"; lang: "bn" | "en"; created_at: string; note: string | null; situation: string | null; people: string | null; hazard_type: string | null; lat: number; lon: number; received_at: string };
const clip = (text: string, max: number) => [...text].slice(0, max).join("");

function summaryOf(r: ReportRow): string {
  const parts = [r.kind === "hazard" ? `hazard ${r.hazard_type ?? ""}` : `sos ${r.situation ?? ""}`.trim(), r.note ?? ""];
  return clip(parts.join(": ").trim(), SUMMARY_MAX);
}

// The model sees an explicit allow-list: the note, the incident fields, a position, and a few neighbours. Never the
// device id, a name, a blood group or an age.
export function buildInput(db: Database.Database, reportId: string, now: Date): AssessmentInput | null {
  const r = db
    .prepare("select id, kind, lang, created_at, note, situation, people, hazard_type, lat, lon, received_at from reports where id = ?")
    .get(reportId) as ReportRow | undefined;
  if (!r) return null;
  const others = db
    .prepare("select id, kind, lang, created_at, note, situation, people, hazard_type, lat, lon, received_at from reports where id != ? order by received_at desc, rowid desc limit ?")
    .all(reportId, NEARBY_SCAN) as ReportRow[];
  const nearby: NearbyReport[] = others
    .map((o) => ({ o, d: distanceM(r.lat, r.lon, o.lat, o.lon) }))
    .filter(({ d }) => d <= NEARBY_RADIUS_M)
    .sort((a, b) => a.d - b.d || (a.o.id < b.o.id ? -1 : 1))
    .slice(0, NEARBY_MAX)
    .map(({ o, d }) => ({ id: o.id, kind: o.kind, summary: summaryOf(o), distance_m: Math.round(d), age_minutes: Math.max(0, Math.round((now.getTime() - Date.parse(o.received_at)) / 60_000)) }));
  return {
    report_id: r.id,
    kind: r.kind,
    lang: r.lang,
    created_at: r.created_at,
    text: r.note,
    ...(r.situation ? { situation: r.situation } : {}),
    ...(r.people ? { people: r.people } : {}),
    ...(r.hazard_type ? { hazard_type: r.hazard_type } : {}),
    lat: r.lat,
    lon: r.lon,
    nearby,
  };
}

type Row = Omit<StoredAssessment, "assessment"> & { incident_type: IncidentAssessment["incident_type"]; priority: IncidentAssessment["priority"]; confidence: number; evidence: string; missing_information: string; possible_related_report_ids: string; recommended_human_action: string; uncertainty: string; summary: string };

export function getAssessment(db: Database.Database, reportId: string, version = REPORT_VERSION): StoredAssessment | null {
  const row = db.prepare("select * from assessments where report_id = ? and report_version = ?").get(reportId, version) as Row | undefined;
  if (!row) return null;
  return {
    report_id: row.report_id,
    report_version: row.report_version,
    status: row.status,
    assessment: {
      incident_type: row.incident_type,
      priority: row.priority,
      confidence: row.confidence,
      evidence: JSON.parse(row.evidence),
      missing_information: JSON.parse(row.missing_information),
      possible_related_report_ids: JSON.parse(row.possible_related_report_ids),
      recommended_human_action: row.recommended_human_action,
      uncertainty: JSON.parse(row.uncertainty),
      summary: row.summary,
      requires_human_review: true,
    },
    provider: row.provider,
    model: row.model,
    prompt_version: row.prompt_version,
    failure_reason: row.failure_reason,
    attempts_total: row.attempts_total,
    latency_ms: row.latency_ms,
    created_at: row.created_at,
    assessed_at: row.assessed_at,
  };
}

function save(db: Database.Database, s: StoredAssessment): void {
  const a = s.assessment;
  db.prepare(
    `insert into assessments (report_id, report_version, status, incident_type, priority, confidence, evidence, missing_information,
       possible_related_report_ids, recommended_human_action, requires_human_review, provider, model, prompt_version, failure_reason,
       attempts_total, latency_ms, created_at, assessed_at, uncertainty, summary)
     values (@report_id, @report_version, @status, @incident_type, @priority, @confidence, @evidence, @missing_information,
       @possible_related_report_ids, @recommended_human_action, 1, @provider, @model, @prompt_version, @failure_reason,
       @attempts_total, @latency_ms, @created_at, @assessed_at, @uncertainty, @summary)
     on conflict (report_id, report_version) do update set
       status = excluded.status, incident_type = excluded.incident_type, priority = excluded.priority, confidence = excluded.confidence,
       evidence = excluded.evidence, missing_information = excluded.missing_information,
       possible_related_report_ids = excluded.possible_related_report_ids, recommended_human_action = excluded.recommended_human_action,
       provider = excluded.provider, model = excluded.model, prompt_version = excluded.prompt_version, failure_reason = excluded.failure_reason,
       attempts_total = excluded.attempts_total, latency_ms = excluded.latency_ms, assessed_at = excluded.assessed_at,
       uncertainty = excluded.uncertainty, summary = excluded.summary
     where assessments.status != 'ok'`,
  ).run({
    report_id: s.report_id,
    report_version: s.report_version,
    status: s.status,
    incident_type: a.incident_type,
    priority: a.priority,
    confidence: a.confidence,
    evidence: JSON.stringify(a.evidence),
    missing_information: JSON.stringify(a.missing_information),
    possible_related_report_ids: JSON.stringify(a.possible_related_report_ids),
    recommended_human_action: a.recommended_human_action,
    uncertainty: JSON.stringify(a.uncertainty),
    summary: a.summary,
    provider: s.provider,
    model: s.model,
    prompt_version: s.prompt_version,
    failure_reason: s.failure_reason,
    attempts_total: s.attempts_total,
    latency_ms: Math.round(s.latency_ms),
    created_at: s.created_at,
    assessed_at: s.assessed_at,
  });
}

// ---- the demo throttle and the one-at-a-time rule ------------------------------------------------------------------

let callTimes: number[] = [];
const inFlight = new Map<string, Promise<AssessResult>>();
export function resetAssessLimiter(): void {
  callTimes = [];
  inFlight.clear();
}

export type AssessDeps = {
  provider: AiAssessmentProvider | null;
  reason?: "not_configured" | "not_implemented" | "unknown_provider" | null;
  now?: () => Date;
  run?: RunDeps;
  maxPerMinute?: number;
};
export type AssessResult =
  | { kind: "not_found" }
  | { kind: "stored"; cached: boolean; stored: StoredAssessment }
  | { kind: "limit_reached"; stored: StoredAssessment }
  | { kind: "not_configured"; reason: string }
  | { kind: "rate_limited" };

// Assess one report. A good saved assessment is returned as is. Otherwise the provider is called once per request, at
// most MAX_TOTAL_ATTEMPTS times in all, and at most maxPerMinute times a minute. Simultaneous requests for one report
// share a single call (within this process).
export function assessReport(db: Database.Database, reportId: string, deps: AssessDeps): Promise<AssessResult> {
  const running = inFlight.get(reportId);
  if (running) return running;
  const p = doAssess(db, reportId, deps).finally(() => inFlight.delete(reportId));
  inFlight.set(reportId, p);
  return p;
}

async function doAssess(db: Database.Database, reportId: string, deps: AssessDeps): Promise<AssessResult> {
  const now = deps.now ?? (() => new Date());
  const existing = getAssessment(db, reportId);
  if (existing?.status === "ok") return { kind: "stored", cached: true, stored: existing };
  const input = buildInput(db, reportId, now());
  if (!input) return { kind: "not_found" };
  if (existing && existing.attempts_total >= MAX_TOTAL_ATTEMPTS) return { kind: "limit_reached", stored: existing };
  if (!deps.provider) return { kind: "not_configured", reason: deps.reason ?? "not_configured" };

  const t = now().getTime();
  callTimes = callTimes.filter((x) => t - x < 60_000);
  if (callTimes.length >= (deps.maxPerMinute ?? DEFAULT_MAX_PER_MINUTE)) return { kind: "rate_limited" };
  callTimes.push(t);

  const outcome = await runAssessment(deps.provider, input, deps.run);
  const at = now().toISOString();
  const stored: StoredAssessment = {
    report_id: reportId,
    report_version: REPORT_VERSION,
    status: outcome.status,
    assessment: outcome.status === "ok" ? outcome.assessment : unavailableAssessment(),
    provider: outcome.provider,
    model: outcome.model,
    prompt_version: outcome.prompt_version,
    failure_reason: outcome.failure_reason,
    attempts_total: (existing?.attempts_total ?? 0) + outcome.attempts,
    latency_ms: outcome.latency_ms,
    created_at: existing?.created_at ?? at,
    assessed_at: at,
  };
  db.transaction(() => {
    save(db, stored);
    // The timeline records what the assessment attempt produced; the assessment itself stays in its own table.
    if (stored.status === "ok") {
      recordReportEvent(db, SYSTEM, reportId, "assessment_generated", `${stored.provider} / ${stored.model}`, at);
      // S5: what the AI proposes becomes suggestions for a coordinator; it changes nothing by itself (N5).
      const a = stored.assessment;
      recordAiSuggestions(db, SYSTEM, { reportId, related: a.possible_related_report_ids, priority: a.priority, provider: stored.provider, model: stored.model, promptVersion: stored.prompt_version, at });
    }
    else recordReportEvent(db, SYSTEM, reportId, "assessment_unavailable", stored.failure_reason ?? "unavailable", at);
  })();
  return { kind: "stored", cached: false, stored: getAssessment(db, reportId) ?? stored };
}
