// Small pure helpers for the responder screens. No I/O.
import type { Priority } from "./assessment";
import { uiText } from "./strings";

// "5 min ago". A time that cannot be read gives "" (never an invented age); a clock ahead of ours gives "just now".
export function ageText(iso: string, nowMs: number): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const min = Math.floor(Math.max(0, nowMs - ms) / 60_000);
  if (min < 1) return uiText("age_now", "en") ?? "";
  if (min < 60) return uiText("age_minutes", "en", { n: min }) ?? "";
  if (min < 60 * 24) return uiText("age_hours", "en", { n: Math.floor(min / 60) }) ?? "";
  return uiText("age_days", "en", { n: Math.floor(min / (60 * 24)) }) ?? "";
}

// Priority colours are design tokens (see globals.css), never hex literals. No green anywhere: a low or unknown priority
// is never shown as "fine" (invariant 8). The map reads the same tokens at run time (readToken in map/tokens.ts).
export const priorityToken = (p: Priority | null): string => `--qs-p-${p ?? "unknown"}`;
export const priorityColor = (p: Priority | null): string => `var(${priorityToken(p)})`;
// A letter on every marker and badge, so priority is never colour alone.
const LETTERS: Record<Priority, string> = { urgent: "U", high: "H", medium: "M", low: "L", unknown: "?" };
export const priorityLetter = (p: Priority | null): string => LETTERS[p ?? "unknown"];
export const PRIORITY_RANK: Record<Priority, number> = { urgent: 4, high: 3, medium: 2, low: 1, unknown: 0 };

// The incident shape the shared map (MapView, workspace mode) draws as markers. Kept here, free of server modules, so
// client components can import it. S8 adapts it to /api/ops/incidents.
import type { IncidentAssessment } from "./assessment";
export type AssessmentWire = {
  report_id: string;
  status: "ok" | "unavailable";
  assessment: IncidentAssessment;
  provider: string | null;
  model: string | null;
  failure_reason: string | null;
  cached: boolean;
  assessed_at: string | null;
};
export type IncidentWire = {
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
  assessment: AssessmentWire | null;
  assessment_status: "pending" | "ok" | "unavailable";
  assessment_failure: string | null;
};
