// AI-4: small pure helpers behind the /report screen. No I/O, safe in the browser.

export type AiView = "pending" | "ok" | "unclassified" | "unavailable" | "slow" | "check_failed";

const BANGLA = /[ঀ-৿]/u;

// The report's `lang` comes from the text itself: any Bangla letter or digit makes it "bn" (so mixed Bangla-English
// is "bn"); anything else is "en". The reporter never has to pick a language under stress.
export function detectLang(text: string): "bn" | "en" {
  return BANGLA.test(text) ? "bn" : "en";
}

// What the screen says about the assessment. Only a stored status can turn into a result; anything else is pending.
export function aiView(status: string | undefined, incidentType: string | undefined): AiView {
  if (status === "ok") return incidentType === "unclassified" ? "unclassified" : "ok";
  if (status === "unavailable") return "unavailable";
  return "pending";
}

export type Bounds = { west: number; south: number; east: number; north: number };

// The middle of the visible map, for "Pin the map centre" (keyboard users pan the map with the arrow keys).
export function boundsCentre(b: Bounds | null): { lat: number; lon: number } | null {
  if (!b) return null;
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  return { lat: round((b.south + b.north) / 2), lon: round((b.west + b.east) / 2) };
}
