// The public shape of an assessment answer, shared by POST /api/assess/:id and POST /api/submit. Server only.
// A result that is not a stored assessment becomes an honest "unavailable" with the safe fallback; nothing is invented.

import { unavailableAssessment } from "./assessment";
import { REPORT_VERSION, type AssessResult, type StoredAssessment } from "./assessments";
import type { AssessmentState } from "./auto-assess";

export const storedWire = (s: StoredAssessment, cached: boolean) => ({
  report_id: s.report_id,
  report_version: s.report_version,
  status: s.status,
  assessment: s.assessment,
  provider: s.provider,
  model: s.model,
  prompt_version: s.prompt_version,
  failure_reason: s.failure_reason,
  attempts: s.attempts_total,
  cached,
  created_at: s.created_at,
  assessed_at: s.assessed_at,
});

export const unavailableWire = (reportId: string, reason: string) => ({
  report_id: reportId,
  report_version: REPORT_VERSION,
  status: "unavailable" as const,
  assessment: unavailableAssessment(),
  provider: null,
  model: null,
  prompt_version: null,
  failure_reason: reason,
  attempts: 0,
  cached: false,
  created_at: null,
  assessed_at: null,
});

// For the submit flow: every result kind becomes a wire body. (The assess route keeps its own status codes.)
export function resultWire(reportId: string, r: AssessResult) {
  switch (r.kind) {
    case "stored":
      return storedWire(r.stored, r.cached);
    case "limit_reached":
      return storedWire(r.stored, true);
    case "not_configured":
      return unavailableWire(reportId, r.reason);
    case "rate_limited":
      return unavailableWire(reportId, "rate_limited");
    case "not_found":
      return unavailableWire(reportId, "not_found");
  }
}

// AI-3b: what POST /api/submit says about a report's assessment at the moment it answers. "pending" carries no
// assessment at all, so nothing can be mistaken for a result.
export function stateWire(reportId: string, st: AssessmentState) {
  switch (st.status) {
    case "ok":
      return storedWire(st.stored, true);
    case "unavailable":
      return st.stored ? storedWire(st.stored, true) : unavailableWire(reportId, st.failure_reason);
    default:
      return { report_id: reportId, report_version: REPORT_VERSION, status: "pending" as const };
  }
}
