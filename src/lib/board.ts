// S8 part 1: the coordinator's "Do this next" list and the suggested team. Pure: no I/O, safe in the browser.
//
// Owns: which incidents need a coordinator decision now, in what order, the one next step for each, and the nearest
// free simulated team for a mission request.
// Must not: act. Every card is a decision a coordinator still takes through the existing, permission-checked routes.
// The AI's part is only what it already said (confidence, doubts, a suggested priority), labelled as AI on screen.
// To extend: a new action is a NextAction kind, a rule in nextAction(), a test in board.test.ts and a button in /ops.

import type { Priority } from "./assessment";
import { distanceM } from "./areas";
import { PRIORITY_RANK } from "./incident-view";

export type BoardMission = { id: string; team: string; status: string; on_site_at?: string | null; observed_at?: string | null };
export type BoardIncident = {
  id: string;
  status: string;
  priority: Priority | null; // the coordinator's
  ai_suggested_priority: Priority | null;
  created_at: string; // the incident was opened; a decision has waited since then
  updated_at: string; // the last change; an approval has waited since the completion report
  report_count: number;
  sources: number; // distinct reporting devices
  people_conflict: boolean;
  pending_suggestions: number;
  location: { lat: number; lon: number } | null;
  missions: BoardMission[];
  ai: { status: "ok" | "unavailable" | "pending"; confidence: number | null; uncertainty: string[] } | null;
};

export type NextAction =
  | { kind: "approve_completion"; missionId: string }
  | { kind: "decide_suggestion" }
  | { kind: "request_mission" }
  | { kind: "review" }
  | { kind: "verify" };

export type Decision = {
  incidentId: string;
  action: NextAction;
  priority: Priority | null;
  priorityByAi: boolean;
  waitingMin: number;
  pendingSuggestions: number; // AI suggestions still open (e.g. "same incident as …"), shown on the card
  reports: number;
  sources: number;
  conflict: boolean;
  ai: BoardIncident["ai"];
};

const FINAL_MISSION = new Set(["completed", "aborted"]);

// The next step in the incident's lifecycle, or null when the coordinator has nothing to decide right now.
function nextAction(i: BoardIncident, priority: Priority | null): NextAction | null {
  const awaiting = i.missions.find((m) => m.status === "completion_reported");
  if (awaiting) return { kind: "approve_completion", missionId: awaiting.id };
  if (i.status !== "open" && i.status !== "verified") return null; // in response (a team works, or worked), or closed
  if (i.missions.some((m) => !FINAL_MISSION.has(m.status))) return null;
  // Never delay a rescue: an urgent or verified incident with no team asks for one before verification or an AI suggestion.
  if (i.status === "verified" || priority === "urgent") return { kind: "request_mission" };
  if (i.pending_suggestions > 0) return { kind: "decide_suggestion" };
  return i.priority === null ? { kind: "review" } : { kind: "verify" };
}

export function nextDecisions(incidents: BoardIncident[], nowMs: number): Decision[] {
  const out: Decision[] = [];
  for (const i of incidents) {
    const priority = i.priority ?? i.ai_suggested_priority;
    const action = nextAction(i, priority);
    if (!action) continue;
    const since = Date.parse(action.kind === "approve_completion" ? i.updated_at : i.created_at);
    out.push({
      incidentId: i.id,
      action,
      priority,
      priorityByAi: i.priority === null && priority !== null,
      waitingMin: Number.isNaN(since) ? 0 : Math.max(0, Math.floor((nowMs - since) / 60_000)),
      pendingSuggestions: i.pending_suggestions,
      reports: i.report_count,
      sources: i.sources,
      conflict: i.people_conflict,
      ai: i.ai,
    });
  }
  const rank = (p: Priority | null) => (p ? PRIORITY_RANK[p] : -1);
  return out.sort((a, b) => rank(b.priority) - rank(a.priority) || b.waitingMin - a.waitingMin || (a.incidentId < b.incidentId ? -1 : 1));
}

export type TeamForSuggestion = { name: string; active_missions: number; base: { lat: number; lon: number; label: string } | null };

// The nearest free team by straight-line distance from its declared base (simulated; no positions are tracked). A free
// team without a base, or an incident without a location, is suggested without a distance. Busy teams never are.
export function suggestTeam(teams: TeamForSuggestion[], at: { lat: number; lon: number } | null): { name: string; distance_m: number | null } | null {
  const free = teams.filter((t) => t.active_missions === 0).sort((a, b) => (a.name < b.name ? -1 : 1));
  if (free.length === 0) return null;
  let best: { name: string; distance_m: number } | null = null;
  if (at) {
    for (const t of free) {
      if (!t.base) continue;
      const d = Math.round(distanceM(at.lat, at.lon, t.base.lat, t.base.lon));
      if (!best || d < best.distance_m) best = { name: t.name, distance_m: d };
    }
  }
  return best ?? { name: free[0].name, distance_m: null };
}
