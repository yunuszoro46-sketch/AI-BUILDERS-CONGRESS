// W2/W3: the USGS earthquake feed (month feed since W3, trimmed to 14 days), parsed and checked before anything reaches a screen.
//
// Owns: the Quake and QuakeFeed types, parsing and validating the USGS GeoJSON summary feed, the five magnitude
// bands, the minimum-magnitude filter, and great-circle distance.
// Must not: do any I/O (fetching and caching live in quake-feed.ts), touch the database or the report queue, or
// invent a value. A field the source does not give stays null; an event that fails a check is dropped and counted.
// To extend: add a field to Quake and to the mapping in parseUsgsFeed, then add a case to quakes.test.ts.

export const USGS_FEED_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_month.geojson";
const USGS_LINK_PREFIX = "https://earthquake.usgs.gov/";
const MAX_QUAKES = 2000;
const MAX_ID = 64;
const MAX_PLACE = 200;
// Date can only represent +-8.64e15 ms; anything outside would throw in toISOString.
const MAX_TIME_MS = 8.64e15;

export type Quake = {
  id: string;
  mag: number;
  place: string | null;
  time: string; // ISO 8601 UTC
  lat: number;
  lon: number;
  depth_km: number;
  url: string | null;
};

export type QuakeFeed = {
  source: "USGS";
  source_url: string;
  fetched_at: string; // when the gateway last got this copy from USGS, ISO 8601 UTC
  quakes: Quake[];
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function toQuake(feature: unknown): Quake | null {
  if (!isRecord(feature)) return null;
  const { id, properties, geometry } = feature;
  if (typeof id !== "string" || id.length < 1 || id.length > MAX_ID) return null;
  if (!isRecord(properties) || properties.type !== "earthquake") return null;
  const { mag, time, place, url } = properties;
  if (!isFiniteNumber(mag) || mag < -2 || mag > 10) return null;
  if (!isFiniteNumber(time) || Math.abs(time) > MAX_TIME_MS) return null;
  if (!isRecord(geometry) || geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) return null;
  const [lon, lat, depth] = geometry.coordinates;
  if (!isFiniteNumber(lon) || !isFiniteNumber(lat) || !isFiniteNumber(depth)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return {
    id,
    mag,
    place: typeof place === "string" && place.length <= MAX_PLACE ? place : null,
    time: new Date(time).toISOString(),
    lat,
    lon,
    depth_km: depth,
    url: typeof url === "string" && url.startsWith(USGS_LINK_PREFIX) ? url : null,
  };
}

// Never throws. null means the body is not a USGS FeatureCollection at all (the caller treats that as a failed fetch).
// generatedMs is the feed's own metadata.generated time (null if missing or unreadable); W3 trims the window from it.
export function parseUsgsFeed(body: unknown): { quakes: Quake[]; skipped: number; generatedMs: number | null } | null {
  if (!isRecord(body) || body.type !== "FeatureCollection" || !Array.isArray(body.features)) return null;
  const seen = new Set<string>();
  const quakes: Quake[] = [];
  let skipped = 0;
  for (const feature of body.features) {
    const q = toQuake(feature);
    if (!q || seen.has(q.id)) {
      skipped++;
      continue;
    }
    seen.add(q.id);
    quakes.push(q);
  }
  quakes.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const generated = isRecord(body.metadata) ? body.metadata.generated : undefined;
  const generatedMs = isFiniteNumber(generated) && Math.abs(generated) <= MAX_TIME_MS ? generated : null;
  return { quakes: quakes.slice(0, MAX_QUAKES), skipped, generatedMs };
}

// W3: the server fetches the month feed and keeps the last `days` days before `endMs` (the feed's generated time, or
// the fetch time). Same order, nothing invented.
export function trimToDays(quakes: readonly Quake[], endMs: number, days: number): Quake[] {
  const from = endMs - days * 86_400_000;
  return quakes.filter((q) => Date.parse(q.time) >= from);
}

// What /api/quakes answers, and what the page keeps on the device: the feed plus whether the gateway's copy is out of date.
export type QuakeFeedWire = QuakeFeed & { stale: boolean };

function wireQuake(q: unknown): Quake | null {
  if (!isRecord(q)) return null;
  const { id, mag, place, time, lat, lon, depth_km, url } = q;
  if (typeof id !== "string" || id.length < 1 || id.length > MAX_ID) return null;
  if (!isFiniteNumber(mag) || !isFiniteNumber(lat) || !isFiniteNumber(lon) || !isFiniteNumber(depth_km)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  if (typeof time !== "string" || Number.isNaN(Date.parse(time))) return null;
  return {
    id,
    mag,
    place: typeof place === "string" && place.length <= MAX_PLACE ? place : null,
    time,
    lat,
    lon,
    depth_km,
    url: typeof url === "string" && url.startsWith(USGS_LINK_PREFIX) ? url : null,
  };
}

// Checks a body that came from /api/quakes or from this device's storage before the page shows it. Never throws.
// null means "not a usable copy" (the page then says there is no copy; it never says there are no earthquakes).
// A malformed event is dropped and the rest kept. A missing `stale` means false.
export function parseQuakeFeedWire(body: unknown): QuakeFeedWire | null {
  if (!isRecord(body) || body.source !== "USGS" || !Array.isArray(body.quakes)) return null;
  const { source_url, fetched_at, stale } = body;
  if (typeof source_url !== "string" || typeof fetched_at !== "string" || Number.isNaN(Date.parse(fetched_at))) return null;
  if (stale !== undefined && typeof stale !== "boolean") return null;
  const quakes = body.quakes.map(wireQuake).filter((q): q is Quake => q !== null);
  return { source: "USGS", source_url, fetched_at, stale: stale ?? false, quakes };
}

export type MagnitudeBand = 1 | 2 | 3 | 4 | 5;

// Below 3, 3-4, 4-5, 5-6, 6 and above.
export function magnitudeBand(mag: number): MagnitudeBand {
  if (mag < 3) return 1;
  if (mag < 4) return 2;
  if (mag < 5) return 3;
  if (mag < 6) return 4;
  return 5;
}

export function filterByMinMag(quakes: readonly Quake[], min: number | null): Quake[] {
  return min === null ? [...quakes] : quakes.filter((q) => q.mag >= min);
}

// Haversine, Earth radius 6371 km.
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
