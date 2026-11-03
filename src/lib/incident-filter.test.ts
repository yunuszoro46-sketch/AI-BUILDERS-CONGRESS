import { describe, expect, it } from "vitest";
import { applyFilters, effectivePriority, effectiveType, NO_FILTERS, activeFilterCount, type Filters } from "./incident-filter";
import type { IncidentWire } from "./incident-view";

const mk = (id: string, over: Partial<IncidentWire> & { priority?: string; type?: string; conf?: number; status?: "ok" | "unavailable" } = {}): IncidentWire => {
  const { priority = "unknown", type = "unclassified", conf = 0, status, ...rest } = over;
  const hasA = status !== undefined || over.assessment !== undefined;
  return {
    id, kind: "sos", created_at: "2026-11-03T10:00:00Z", received_at: "2026-11-03T10:00:00Z", lat: 23.77, lon: 90.37, accuracy_m: 0,
    location_source: "manual", people: null, situation: null, hazard_type: null, edge_id: null, note: null, lang: "en", state: "received", review_status: "submitted",
    assessment_status: hasA ? (status ?? "ok") : "pending", assessment_failure: null,
    assessment: hasA ? { report_id: id, status: status ?? "ok", assessment: { incident_type: type, priority, confidence: conf, evidence: [], missing_information: [], possible_related_report_ids: [], recommended_human_action: "", requires_human_review: true } as never, provider: "mock", model: "m", failure_reason: null, cached: false, assessed_at: null } : null,
    ...rest,
  };
};
const ids = (l: IncidentWire[]) => l.map((i) => i.id);
const f = (o: Partial<Filters>): Filters => ({ ...NO_FILTERS, ...o });

describe("effective priority and type", () => {
  it("an unassessed or unavailable report is priority unknown and type unclassified, never a guess", () => {
    expect(effectivePriority(mk("a"))).toBe("unknown");
    expect(effectivePriority(mk("a", { status: "unavailable", priority: "urgent" }))).toBe("unknown");
    expect(effectiveType(mk("a", { status: "unavailable", type: "fire" }))).toBe("unclassified");
    expect(effectivePriority(mk("a", { status: "ok", priority: "high" }))).toBe("high");
  });
});

describe("applyFilters", () => {
  const list = [
    mk("urgent-fire", { status: "ok", priority: "urgent", type: "fire", conf: 0.9 }),
    mk("high-injury", { status: "ok", priority: "high", type: "injury", conf: 0.7, state: "acknowledged" }),
    mk("none"),
    mk("down", { status: "unavailable" }),
  ];
  it("no filters keeps everything and keeps the order", () => {
    expect(ids(applyFilters(list, NO_FILTERS))).toEqual(["urgent-fire", "high-injury", "none", "down"]);
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
  });
  it("priority: several allowed at once; unknown includes unassessed reports so nothing hides", () => {
    expect(ids(applyFilters(list, f({ priorities: ["urgent", "high"] })))).toEqual(["urgent-fire", "high-injury"]);
    expect(ids(applyFilters(list, f({ priorities: ["unknown"] })))).toEqual(["none", "down"]);
  });
  it("type", () => {
    expect(ids(applyFilters(list, f({ types: ["injury"] })))).toEqual(["high-injury"]);
    expect(ids(applyFilters(list, f({ types: ["unclassified"] })))).toEqual(["none", "down"]);
  });
  it("status: not yet seen by a verifier / seen or later / AI unavailable", () => {
    expect(ids(applyFilters(list, f({ status: "unreviewed" })))).toEqual(["urgent-fire", "none", "down"]);
    expect(ids(applyFilters(list, f({ status: "reviewed" })))).toEqual(["high-injury"]);
    expect(ids(applyFilters(list, f({ status: "ai_unavailable" })))).toEqual(["none", "down"]);
  });
  it("minimum confidence hides low-confidence AI results but never hides a report the AI did not assess", () => {
    expect(ids(applyFilters(list, f({ minConfidence: 0.8 })))).toEqual(["urgent-fire", "none", "down"]);
  });
  it("in view: only reports inside the map box", () => {
    const far = mk("far", { lat: 23.9, lon: 90.5 });
    const b = { west: 90.3, south: 23.7, east: 90.4, north: 23.8 };
    expect(ids(applyFilters([...list, far], f({ inView: b })))).toEqual(["urgent-fire", "high-injury", "none", "down"]);
  });
  it("filters combine with AND and count as active", () => {
    const flt = f({ priorities: ["urgent"], status: "unreviewed" });
    expect(ids(applyFilters(list, flt))).toEqual(["urgent-fire"]);
    expect(activeFilterCount(flt)).toBe(2);
  });
});
