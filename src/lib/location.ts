// Location honesty (plan item 4): the accuracy circle is always drawn, a banner shows over 100 m,
// and a long-press pin works when there is no fix. Pure helpers, no browser APIs; the map
// component draws what these return and T06 copies a Fix into the SOS report.

export type Fix = {
  lat: number;
  lon: number;
  accuracy_m: number | null; // null = unknown, never 0 (0 would claim a perfect fix)
  captured_at: string; // ISO-8601 UTC
  source: "gnss" | "manual";
};

export const ACCURACY_BANNER_M = 100;

// Unknown, invalid or negative accuracy is treated as needing the banner, never as precise.
export function accuracyBannerNeeded(accuracyM: number | null): boolean {
  if (accuracyM === null || !Number.isFinite(accuracyM) || accuracyM < 0) return true;
  return accuracyM > ACCURACY_BANNER_M;
}

// A circle of `radiusM` metres as a GeoJSON Polygon ([lon, lat] order). Uses the local metres per
// degree at the centre latitude, which is accurate to well under 0.5% at ward scale.
export function circlePolygon(lat: number, lon: number, radiusM: number, steps = 64): { type: "Polygon"; coordinates: number[][][] } {
  const r = Math.max(radiusM, 0.5);
  const mPerDegLat = 111_132.954 - 559.822 * Math.cos((2 * lat * Math.PI) / 180) + 1.175 * Math.cos((4 * lat * Math.PI) / 180);
  const mPerDegLon = (Math.PI / 180) * 6_378_137 * Math.cos((lat * Math.PI) / 180);
  const ring: number[][] = [];
  for (let i = 0; i < steps; i++) {
    const a = (2 * Math.PI * i) / steps;
    ring.push([lon + (r * Math.cos(a)) / mPerDegLon, lat + (r * Math.sin(a)) / mPerDegLat]);
  }
  ring.push(ring[0]);
  return { type: "Polygon", coordinates: [ring] };
}

type PositionLike = { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number };

// From the browser's GeolocationPosition. captured_at is the position's own timestamp, not "now",
// so a stale fix stays visibly stale.
export function fixFromPosition(pos: PositionLike): Fix {
  const acc = pos.coords.accuracy;
  return {
    lat: pos.coords.latitude,
    lon: pos.coords.longitude,
    accuracy_m: typeof acc === "number" && Number.isFinite(acc) && acc >= 0 ? acc : null,
    captured_at: new Date(pos.timestamp).toISOString(),
    source: "gnss",
  };
}

export function manualFix(lat: number, lon: number, now: Date): Fix {
  if (!(Number.isFinite(lat) && lat >= -90 && lat <= 90)) throw new Error("manualFix: lat out of range");
  if (!(Number.isFinite(lon) && lon >= -180 && lon <= 180)) throw new Error("manualFix: lon out of range");
  return { lat, lon, accuracy_m: null, captured_at: now.toISOString(), source: "manual" };
}
