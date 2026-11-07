import feni from "../../data/areas/feni.json";
import oldDhaka from "../../data/areas/old-dhaka.json";
import shyamoli from "../../data/areas/shyamoli.json";

// S8a (Plan v9): the areas Rokkha has a map for. Each is data/areas/<id>.json, built by `npm run area -- <id>`
// into public/map/areas/<id>/ (map tiles, build record, street graph). F1 (owner, 7 Nov 2026): Feni is the main flood
// area and /ops opens on it; Old Dhaka stays for waterlogging and earthquake and is the citizen page's area; Shyamoli
// stays in code but leaves the demo. Pure helpers; no browser or network use.
// To extend: add data/areas/<id>.json, run `npm run area -- <id> --fetch`, and add one import and one line to AREAS.

export type Bbox = { west: number; south: number; east: number; north: number };

export function validateBbox(b: Bbox): Bbox {
  if (!(b.west >= -180 && b.west <= 180)) throw new Error("bbox west out of range");
  if (!(b.east >= -180 && b.east <= 180)) throw new Error("bbox east out of range");
  if (!(b.south >= -90 && b.south <= 90)) throw new Error("bbox south out of range");
  if (!(b.north >= -90 && b.north <= 90)) throw new Error("bbox north out of range");
  if (!(b.west < b.east)) throw new Error("bbox west must be less than east");
  if (!(b.south < b.north)) throw new Error("bbox south must be less than north");
  return b;
}

export function bboxCenter(b: Bbox): { lat: number; lon: number } {
  return { lat: round4((b.south + b.north) / 2), lon: round4((b.west + b.east) / 2) };
}

export function isInsideBbox(lat: number, lon: number, b: Bbox): boolean {
  return lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east;
}

// Haversine distance in metres. Good to well under 0.1% at this scale.
export function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

// river (S9a): the GloFAS cell used for the river forecast, or null when the area has no usable one.
export type River = { lat: number; lon: number; note: string };
export type Area = { id: string; name: string; name_bn: string | null; bbox: Bbox; center: { lat: number; lon: number }; river: River | null };

function area(json: { id: string; name: string; name_bn?: string | null; bbox: Bbox; river?: River }): Area {
  const bbox = validateBbox(json.bbox);
  return { id: json.id, name: json.name, name_bn: json.name_bn ?? null, bbox, center: bboxCenter(bbox), river: json.river ?? null };
}

export const AREAS: readonly Area[] = [area(feni), area(oldDhaka), area(shyamoli)];
export const DEFAULT_AREA_ID = "old-dhaka";
// The /ops area switcher: the demo areas only, opening on Feni.
export const OPS_DEFAULT_AREA_ID = "feni";
export const DEMO_AREAS: readonly Area[] = ["feni", "old-dhaka"].map((id) => AREAS.find((a) => a.id === id) as Area);

export function areaById(id: string): Area | undefined {
  return AREAS.find((a) => a.id === id);
}

// For a remembered or requested id that may no longer exist.
export function areaOrDefault(id: string | null | undefined): Area {
  return (id ? areaById(id) : undefined) ?? (areaById(DEFAULT_AREA_ID) as Area);
}

// For /ops: a remembered id that is not a demo area (Shyamoli, or one removed) opens Feni.
export function opsAreaOrDefault(id: string | null | undefined): Area {
  return DEMO_AREAS.find((a) => a.id === id) ?? (areaById(OPS_DEFAULT_AREA_ID) as Area);
}

// S8: /ops opens over Dhaka and zooms into the area; F1: an area far from Dhaka (Feni) opens over itself instead.
const DHAKA: [number, number] = [90.4, 23.78]; // [lon, lat]
export function openingCenter(a: Area): [number, number] {
  return distanceM(DHAKA[1], DHAKA[0], a.center.lat, a.center.lon) < 50_000 ? DHAKA : [a.center.lon, a.center.lat];
}

// The shared map style (public/map/style.json) with its one source pointed at this area's pack.
export function styleForArea<S extends { sources: { area: { url?: string } } }>(style: S, id: string): S {
  return { ...style, sources: { ...style.sources, area: { ...style.sources.area, url: areaFiles(id).tiles } } };
}

export function areaFiles(id: string): { tiles: string; build: string; graph: string; landmarks: string } {
  return { tiles: `pmtiles:///map/areas/${id}/area.pmtiles`, build: `/map/areas/${id}/build.json`, graph: `/map/areas/${id}/graph.json`, landmarks: `/map/areas/${id}/landmarks.json` };
}

// /report (owner, 7 Nov 2026): the area holding the citizen's location; before a location (or outside every area), the
// server's DEMO_AREA; an unknown or missing DEMO_AREA falls back to the default.
export function citizenArea(pos: { lat: number; lon: number } | null, demoAreaId: string | null | undefined): Area {
  return (pos && AREAS.find((a) => isInsideBbox(pos.lat, pos.lon, a.bbox))) || areaOrDefault(demoAreaId);
}

// S8b: the area whose box holds a point (the citizen's report), else the default.
export function areaAt(lat: number, lon: number): Area {
  return AREAS.find((a) => isInsideBbox(lat, lon, a.bbox)) ?? areaOrDefault(null);
}
