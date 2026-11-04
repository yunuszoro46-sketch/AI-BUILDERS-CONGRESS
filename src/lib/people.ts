// S4 (SPEC §9, Product Direction v2 §3): people counts. Pure; no I/O; safe in the browser.
//
// Owns: turning a report's people bucket and situation into a sourced range, deciding when two reports conflict, and
// the per-condition view a coordinator reads. Counts from different sources are NEVER added, subtracted or merged: each
// value is shown with its source, and an official count is only ever one a coordinator verified.
// Must not: produce a total, pick a winner between reports, or let an AI value stand for a verified one.
// To extend: a new source kind (S6: field observation, mission update) is a new PeopleSource.kind; the view does not change.

import type { Priority } from "./assessment";

export const CONDITIONS = ["possibly_trapped", "injured", "needs_help"] as const;
export type Condition = (typeof CONDITIONS)[number];
export type Range = { min: number | null; max: number | null }; // min null = unknown; max null with a min = "or more"

export type PeopleSource = Range & { kind: "report"; sourceId: string; condition: Condition; at: string };
export type VerifiedCount = Range & { condition: Condition; username: string; organisation: string; at: string; note: string | null };
export type ConditionView = { condition: Condition; sources: PeopleSource[]; conflict: boolean; verified: VerifiedCount | null };

// The report form's people bucket.
export function rangeOf(people: string | null): Range {
  if (people === "1") return { min: 1, max: 1 };
  if (people === "2-5") return { min: 2, max: 5 };
  if (people === "6+") return { min: 6, max: null };
  return { min: null, max: null };
}

// The report form's situation.
export function conditionOf(situation: string | null): Condition {
  if (situation === "trapped") return "possibly_trapped";
  if (situation === "injured" || situation === "medical") return "injured";
  return "needs_help";
}

export function rangeLabel(min: number | null, max: number | null): string {
  if (min === null) return "unknown";
  if (max === null) return `${min} or more`;
  return min === max ? String(min) : `${min}–${max}`;
}

// Two reported ranges can both be true only if they overlap. An unknown count never conflicts with anything.
export function rangesOverlap(a: Range, b: Range): boolean {
  if (a.min === null || b.min === null) return true;
  const aMax = a.max ?? Infinity;
  const bMax = b.max ?? Infinity;
  return a.min <= bMax && b.min <= aMax;
}

export function peopleView(sources: readonly PeopleSource[], verified: readonly VerifiedCount[]): ConditionView[] {
  const out: ConditionView[] = [];
  for (const condition of CONDITIONS) {
    const own = sources.filter((s) => s.condition === condition).sort((a, b) => a.at.localeCompare(b.at));
    const checks = verified.filter((v) => v.condition === condition).sort((a, b) => a.at.localeCompare(b.at));
    if (own.length === 0 && checks.length === 0) continue;
    const conflict = own.some((a, i) => own.slice(i + 1).some((b) => !rangesOverlap(a, b)));
    out.push({ condition, sources: own, conflict, verified: checks.at(-1) ?? null });
  }
  return out;
}

export const PRIORITY_RANK: Record<Priority, number> = { urgent: 4, high: 3, medium: 2, low: 1, unknown: 0 };

// The AI's suggestion for an incident: the most urgent priority among its reports' usable assessments, so a conflict
// keeps the more urgent one. Advisory: it sorts the work list until a coordinator sets the official priority.
export function suggestedPriority(priorities: readonly (Priority | null)[]): Exclude<Priority, "unknown"> | null {
  let best: Priority | null = null;
  for (const p of priorities) if (p && p !== "unknown" && (best === null || PRIORITY_RANK[p] > PRIORITY_RANK[best])) best = p;
  return best as Exclude<Priority, "unknown"> | null;
}
