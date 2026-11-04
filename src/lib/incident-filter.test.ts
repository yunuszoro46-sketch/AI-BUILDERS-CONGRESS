import { describe, expect, it } from "vitest";
import { effectivePriority } from "./incident-filter";
import type { IncidentWire } from "./incident-view";

const mk = (id: string, over: Partial<IncidentWire> & { priority?: string; type?: string; conf?: number; status?: "ok" | "unavailable" } = {}): IncidentWire => {
  const { priority = "unknown", type = "unclassified", conf = 0, status, ...rest } = over;
  const hasA = status !== undefined || over.assessment !== undefined;
  return {
    id, kind: "sos", created_at: "2026-11-03T10:00:00Z", received_at: "2026-11-03T10:00:00Z", lat: 23.77, lon: 90.37, accuracy_m: 0,
    location_source: "manual", people: null, situation: null, hazard_type: null, edge_id: null, note: null, lang: "en", state: "received", incident_status: "open",
    assessment_status: hasA ? (status ?? "ok") : "pending", assessment_failure: null,
    assessment: hasA ? { report_id: id, status: status ?? "ok", assessment: { incident_type: type, priority, confidence: conf, evidence: [], missing_information: [], possible_related_report_ids: [], recommended_human_action: "", requires_human_review: true } as never, provider: "mock", model: "m", failure_reason: null, cached: false, assessed_at: null } : null,
    ...rest,
  };
};

describe("effective priority", () => {
  it("an unassessed or unavailable report is priority unknown, never a guess", () => {
    expect(effectivePriority(mk("a"))).toBe("unknown");
    expect(effectivePriority(mk("a", { status: "unavailable", priority: "urgent" }))).toBe("unknown");
    expect(effectivePriority(mk("a", { status: "ok", priority: "high" }))).toBe("high");
  });
});

// S3: the applyFilters / activeFilterCount tests were retired with the workspace filter panel they served.
