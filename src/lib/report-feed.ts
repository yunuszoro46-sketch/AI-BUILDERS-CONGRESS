// The responder feed (browser-demo slice). Server only. Every stored report with its AI assessment, if any, most urgent
// first. Read only: it never calls a provider and never changes a report. The device id and the SOS profile fields
// (name, blood group, age) are not selected, so they cannot leak.

import type Database from "better-sqlite3";
import { type StoredAssessment } from "./assessments";
import { assessmentState } from "./auto-assess";
import type { Priority } from "./assessment";

export type Incident = {
  id: string;
  kind: "sos" | "hazard";
  created_at: string;
  received_at: string;
  lat: number;
  lon: number;
  accuracy_m: number;
  location_source: "gnss" | "manual";
  people: string | null;
  situation: string | null;
  hazard_type: string | null;
  edge_id: string | null;
  note: string | null;
  lang: "bn" | "en";
  state: string;
  incident_status: string;
  assessment: StoredAssessment | null;
  // AI-3b: pending = saved, not attempted yet; unavailable = attempted, no usable result (assessment_failure says why).
  assessment_status: "pending" | "ok" | "unavailable";
  assessment_failure: string | null;
};

const RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3, unknown: 4 };
// A report with no stored assessment sorts after every assessed one, including "unknown".
const UNASSESSED = 5;

// Legacy public feed (until S3 replaces it with /api/ops/*). incident_status is the status of the incident the report
// belongs to now (schema 7); it replaced the per-report review_status.
const COLUMNS = `r.id, r.kind, r.created_at, r.received_at, r.lat, r.lon, r.accuracy_m, r.location_source, r.people, r.situation,
  r.hazard_type, r.edge_id, r.note, r.lang, r.state, i.status as incident_status`;
const FROM = "reports r join report_links l on l.report_id = r.id join incidents i on i.id = l.incident_id";
type Base = Omit<Incident, "assessment" | "assessment_status" | "assessment_failure">;

function withAssessment(db: Database.Database, r: Base): Incident {
  const st = assessmentState(db, r.id);
  return {
    ...r,
    assessment: st.status === "ok" || st.status === "unavailable" ? (st.stored ?? null) : null,
    assessment_status: st.status === "ok" || st.status === "unavailable" ? st.status : "pending",
    assessment_failure: st.status === "unavailable" ? st.failure_reason : null,
  };
}

export function getIncident(db: Database.Database, id: string): Incident | null {
  const r = db.prepare(`select ${COLUMNS} from ${FROM} where r.id = ?`).get(id) as Base | undefined;
  return r ? withAssessment(db, r) : null;
}

export function listIncidents(db: Database.Database): Incident[] {
  const rows = db.prepare(`select ${COLUMNS} from ${FROM} order by r.received_at desc, r.rowid desc`).all() as Base[];
  const incidents = rows.map((r) => withAssessment(db, r));
  const rank = (i: Incident) => (i.assessment ? RANK[i.assessment.assessment.priority] : UNASSESSED);
  // Array.prototype.sort is stable, so the newest-first order from SQL is kept inside one rank.
  return incidents.sort((a, b) => rank(a) - rank(b));
}
