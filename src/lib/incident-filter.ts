// Filters for the responder workspace. Pure; no I/O. A filter only HIDES rows from the view: it never changes a report,
// and a report the AI did not assess is "unknown" / "unclassified", never dropped by a priority or type filter that
// names those values, and never dropped by the confidence filter (no confidence is not low confidence).
import type { IncidentType, Priority } from "./assessment";
import type { IncidentWire } from "./incident-view";

export type Bounds = { west: number; south: number; east: number; north: number };
export type StatusFilter = "all" | "unreviewed" | "reviewed" | "ai_unavailable";
export type Filters = {
  priorities: Priority[]; // empty = all
  types: IncidentType[]; // empty = all
  status: StatusFilter;
  minConfidence: number; // 0 = off
  inView: Bounds | null; // null = whole ward
};
export const NO_FILTERS: Filters = { priorities: [], types: [], status: "all", minConfidence: 0, inView: null };

const ok = (i: IncidentWire) => (i.assessment?.status === "ok" ? i.assessment.assessment : null);
export const effectivePriority = (i: IncidentWire): Priority => ok(i)?.priority ?? "unknown";
export const effectiveType = (i: IncidentWire): IncidentType => ok(i)?.incident_type ?? "unclassified";

export function applyFilters(list: IncidentWire[], f: Filters): IncidentWire[] {
  return list.filter((i) => {
    if (f.priorities.length && !f.priorities.includes(effectivePriority(i))) return false;
    if (f.types.length && !f.types.includes(effectiveType(i))) return false;
    if (f.status === "unreviewed" && i.state !== "received") return false;
    if (f.status === "reviewed" && i.state === "received") return false;
    if (f.status === "ai_unavailable" && ok(i)) return false;
    const a = ok(i);
    if (f.minConfidence > 0 && a && a.confidence < f.minConfidence) return false;
    if (f.inView) {
      const b = f.inView;
      if (i.lon < b.west || i.lon > b.east || i.lat < b.south || i.lat > b.north) return false;
    }
    return true;
  });
}

export function activeFilterCount(f: Filters): number {
  return (f.priorities.length ? 1 : 0) + (f.types.length ? 1 : 0) + (f.status !== "all" ? 1 : 0) + (f.minConfidence > 0 ? 1 : 0) + (f.inView ? 1 : 0);
}
