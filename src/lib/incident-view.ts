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

// Colours for priority. No green anywhere: a low or unknown priority is never shown as "fine" (invariant 8).
const COLORS: Record<Priority, string> = { urgent: "#b91c1c", high: "#ea580c", medium: "#ca8a04", low: "#2563eb", unknown: "#6b7280" };
export const priorityColor = (p: Priority | null): string => COLORS[p ?? "unknown"];

// What the browser receives from /api/incidents and /api/submit. Kept here, free of server modules, so client
// components can import it.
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
  assessment: AssessmentWire | null;
};
