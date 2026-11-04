// What the shared map needs from an incident: its effective priority, and the map-box type. Pure; no I/O.
// A report the AI did not assess, or could not, is "unknown", never a guess (invariant 6).
// (S3: the old workspace's filter functions were removed with the workspace.)
import type { Priority } from "./assessment";
import type { IncidentWire } from "./incident-view";

export type Bounds = { west: number; south: number; east: number; north: number };

const ok = (i: IncidentWire) => (i.assessment?.status === "ok" ? i.assessment.assessment : null);
export const effectivePriority = (i: IncidentWire): Priority => ok(i)?.priority ?? "unknown";
