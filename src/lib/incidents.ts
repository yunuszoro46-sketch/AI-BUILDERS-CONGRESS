// The responder feed (browser-demo slice). Server only. Every stored report with its AI assessment, if any, most urgent
// first. Read only: it never calls a provider and never changes a report. The device id and the SOS profile fields
// (name, blood group, age) are not selected, so they cannot leak.

import type Database from "better-sqlite3";
import { getAssessment, type StoredAssessment } from "./assessments";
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
  review_status: string;
  assessment: StoredAssessment | null;
};

const RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3, unknown: 4 };
// A report with no stored assessment sorts after every assessed one, including "unknown".
const UNASSESSED = 5;

export function listIncidents(db: Database.Database): Incident[] {
  const rows = db
    .prepare(
      `select id, kind, created_at, received_at, lat, lon, accuracy_m, location_source, people, situation,
         hazard_type, edge_id, note, lang, state, review_status
       from reports order by received_at desc, rowid desc`,
    )
    .all() as Omit<Incident, "assessment">[];
  const incidents = rows.map((r) => ({ ...r, assessment: getAssessment(db, r.id) }));
  const rank = (i: Incident) => (i.assessment ? RANK[i.assessment.assessment.priority] : UNASSESSED);
  // Array.prototype.sort is stable, so the newest-first order from SQL is kept inside one rank.
  return incidents.sort((a, b) => rank(a) - rank(b));
}
