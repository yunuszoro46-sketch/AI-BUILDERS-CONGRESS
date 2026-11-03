// W3: statistics for the last 14 days and the detail lookup. Pure, no I/O.
//
// Owns: grouping a copy of the feed by Asia/Dhaka calendar day and by magnitude band, and finding one earthquake by id.
// Must not: invent an event, predict anything, or end the window at the device clock. The window ends on the day the
// copy was fetched, so an old copy never shows empty recent days as "no earthquakes" (invariant 10). Counts only.
// To extend: add a field to QuakeStats and a case to quake-stats.test.ts.

import { magnitudeBand, type MagnitudeBand, type Quake, type QuakeFeedWire } from "./quakes";

export const STATS_DAYS = 14;
const DHAKA_OFFSET_MS = 6 * 3_600_000; // UTC+6, no daylight saving
const DAY_MS = 86_400_000;

export const BAND_LABELS: Record<MagnitudeBand, string> = { 1: "below 3", 2: "3–4", 3: "4–5", 4: "5–6", 5: "6 and above" };

export type QuakeStats = {
  from: string; // first Dhaka day in the window, YYYY-MM-DD
  to: string; // the Dhaka day the copy was fetched
  total: number;
  byDay: { day: string; count: number }[]; // oldest first, every day present, zeros kept
  byBand: { band: MagnitudeBand; label: string; count: number }[];
};

const dayIndex = (ms: number) => Math.floor((ms + DHAKA_OFFSET_MS) / DAY_MS);
const dayName = (index: number) => new Date(index * DAY_MS).toISOString().slice(0, 10);

// The Asia/Dhaka calendar day of an ISO time, or null when it cannot be read.
export function dhakaDay(iso: string): string | null {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : dayName(dayIndex(ms));
}

export function quakeStats(quakes: readonly Quake[], fetchedAt: string, days = STATS_DAYS): QuakeStats | null {
  const endMs = Date.parse(fetchedAt);
  if (Number.isNaN(endMs)) return null;
  const last = dayIndex(endMs);
  const first = last - days + 1;
  const dayCounts = new Array<number>(days).fill(0);
  const bandCounts: Record<MagnitudeBand, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  for (const q of quakes) {
    const ms = Date.parse(q.time);
    if (Number.isNaN(ms) || ms > endMs) continue;
    const i = dayIndex(ms);
    if (i < first || i > last) continue;
    dayCounts[i - first]++;
    bandCounts[magnitudeBand(q.mag)]++;
    total++;
  }
  return {
    from: dayName(first),
    to: dayName(last),
    total,
    byDay: dayCounts.map((count, i) => ({ day: dayName(first + i), count })),
    byBand: ([1, 2, 3, 4, 5] as const).map((band) => ({ band, label: BAND_LABELS[band], count: bandCounts[band] })),
  };
}

export function findQuake(feed: QuakeFeedWire | null, id: string): Quake | null {
  if (!feed || id === "") return null;
  return feed.quakes.find((q) => q.id === id) ?? null;
}
