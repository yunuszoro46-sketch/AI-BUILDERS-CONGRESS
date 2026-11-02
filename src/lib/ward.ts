import ward from "../../data/ward.json";

// The demo ward (plan section 1b): one bounding box the map centres on and the routing graph is cut
// to. Pure helpers; no browser or network use, so T06/T07/T10 can share them.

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

export const WARD = {
  id: ward.id as string,
  name: ward.name as string,
  name_bn: ward.name_bn as string | null,
  bbox: validateBbox(ward.bbox as Bbox),
  center: bboxCenter(ward.bbox as Bbox),
};
