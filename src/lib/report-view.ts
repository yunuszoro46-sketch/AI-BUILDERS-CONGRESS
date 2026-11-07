// AI-4: small pure helpers behind the /report screen. No I/O, safe in the browser.

import { hhmmDhaka } from "./quake-view";
import { ISO_WITH_ZONE } from "./validate";

const BANGLA = /[ঀ-৿]/u;

// The report's `lang` comes from the text itself: any Bangla letter or digit makes it "bn" (so mixed Bangla-English
// is "bn"); anything else is "en". The reporter never has to pick a language under stress.
export function detectLang(text: string): "bn" | "en" {
  return BANGLA.test(text) ? "bn" : "en";
}

export type Bounds = { west: number; south: number; east: number; north: number };

// The middle of the visible map, for "Pin the map centre" (keyboard users pan the map with the arrow keys).
export function boundsCentre(b: Bounds | null): { lat: number; lon: number } | null {
  if (!b) return null;
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  return { lat: round((b.south + b.north) / 2), lon: round((b.west + b.east) / 2) };
}

// S7 (SPEC §5, ADR 0003, N4): the citizen's view of one report, from the phone's stored copy. The keys are strings.ts
// entries. "sending" is a transient flag, never stored. A report counts as received only with a valid receipt time from
// the server; anything unexpected falls back to "saved on this phone", never to a later step.
export type CitizenStatusKey = "cs_saved" | "cs_sending" | "cs_received" | "cs_acknowledged" | "cs_refused";
export type CitizenStatus = { key: CitizenStatusKey; time: string | null; reason: string | null };
type StoredView = { state: string; received_at: string | null; rejection?: { reason: string | null; error: string } | null };

export function citizenStatus(r: StoredView, sending: boolean): CitizenStatus {
  const time = typeof r.received_at === "string" && ISO_WITH_ZONE.test(r.received_at) ? hhmmDhaka(r.received_at) : null;
  if ((r.state === "gateway" || r.state === "acknowledged") && time) {
    // The server gives no acknowledgement time, so that line carries none.
    return r.state === "acknowledged" ? { key: "cs_acknowledged", time: null, reason: null } : { key: "cs_received", time, reason: null };
  }
  if (r.state === "saved" && r.rejection) return { key: "cs_refused", time: null, reason: r.rejection.reason ?? r.rejection.error };
  return { key: sending ? "cs_sending" : "cs_saved", time: null, reason: null };
}

// UI pass (owner, 7 Nov 2026): the step line under each report: 0 saved on this phone, 1 received by the server,
// 2 seen by a coordinator. Read from citizenStatus(), so a step shows only once it has happened (N4).
export function reportStep(key: CitizenStatusKey): { at: 0 | 1 | 2; problem: boolean } {
  if (key === "cs_acknowledged") return { at: 2, problem: false };
  if (key === "cs_received") return { at: 1, problem: false };
  return { at: 0, problem: key === "cs_refused" };
}
