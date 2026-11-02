import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { WARD, bboxCenter, distanceM, isInsideBbox, validateBbox, type Bbox } from "./ward";

// T04: the map centres on the ward bbox from data/ward.json. The demo ward is Shyamoli, chosen from
// OpenStreetMap at the desk on 3 Nov 2026 (pivot of 3 Nov). The data files must agree with each other.

const root = path.resolve(import.meta.dirname, "../..");
const wardJson = JSON.parse(fs.readFileSync(path.join(root, "data/ward.json"), "utf8"));
const facilitiesJson = JSON.parse(fs.readFileSync(path.join(root, "data/facilities.json"), "utf8"));

describe("data/ward.json", () => {
  it("has an id, a name and a bbox in west, south, east, north order", () => {
    expect(wardJson.id).toBe("shyamoli-demo");
    expect(typeof wardJson.name).toBe("string");
    expect(Object.keys(wardJson.bbox).sort()).toEqual(["east", "north", "south", "west"]);
  });

  it("is inside Dhaka and about 1.5 km by 1.7 km (plan item 1)", () => {
    const b: Bbox = wardJson.bbox;
    expect(b.south).toBeGreaterThan(23.6);
    expect(b.north).toBeLessThan(23.95);
    expect(b.west).toBeGreaterThan(90.3);
    expect(b.east).toBeLessThan(90.5);
    const widthM = distanceM(b.south, b.west, b.south, b.east);
    const heightM = distanceM(b.south, b.west, b.north, b.west);
    expect(widthM).toBeGreaterThan(1400);
    expect(widthM).toBeLessThan(1600);
    expect(heightM).toBeGreaterThan(1600);
    expect(heightM).toBeLessThan(1800);
  });

  it("is the bbox the code imports", () => {
    expect(WARD.bbox).toEqual(wardJson.bbox);
    expect(WARD.id).toBe(wardJson.id);
  });

  it("records how it was chosen and the OSM extract timestamp (filled by data/build-map.sh)", () => {
    expect(wardJson.chosen_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof wardJson.chosen_how).toBe("string");
    expect("osm_extract_timestamp" in wardJson).toBe(true);
  });
});

describe("data/facilities.json agrees with the ward", () => {
  const list: { id: string; type: string; name: string; lat: number; lon: number; phone: unknown; verified_by: string; verified_on: string; source: string }[] =
    facilitiesJson.facilities;

  it("has 3 hospitals and 2 open spaces (plan item 1; exits come in T14)", () => {
    expect(list.filter((f) => f.type === "hospital")).toHaveLength(3);
    expect(list.filter((f) => f.type === "open_space")).toHaveLength(2);
  });

  const facilityIds: string[] = list.map((f) => f.id);
  it.each(facilityIds)("%s has the required fields and sits inside the ward bbox", (id) => {
    const f = list.find((x) => x.id === id)!;
    expect(typeof f.name).toBe("string");
    expect(f.phone === null || typeof f.phone === "string").toBe(true);
    expect(f.verified_by.length).toBeGreaterThan(0);
    expect(f.verified_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(f.source).toMatch(/OpenStreetMap (node|way|relation)\/\d+/);
    expect(isInsideBbox(f.lat, f.lon, WARD.bbox), `${id} is outside the ward`).toBe(true);
  });

  it("ids are unique", () => {
    expect(new Set(list.map((f) => f.id)).size).toBe(list.length);
  });
});

describe("bbox helpers", () => {
  const b: Bbox = { west: 90.3594, south: 23.7614, east: 90.3742, north: 23.7768 };

  it("bboxCenter is the midpoint", () => {
    expect(bboxCenter(b)).toEqual({ lat: 23.7691, lon: 90.3668 });
  });

  it("isInsideBbox is inclusive of the edges", () => {
    expect(isInsideBbox(23.7691, 90.3668, b)).toBe(true);
    expect(isInsideBbox(23.7614, 90.3594, b)).toBe(true);
    expect(isInsideBbox(23.7768, 90.3742, b)).toBe(true);
    expect(isInsideBbox(23.7613, 90.3668, b)).toBe(false);
    expect(isInsideBbox(23.7691, 90.3743, b)).toBe(false);
  });

  it("validateBbox rejects a box whose edges are in the wrong order or out of range", () => {
    expect(() => validateBbox(b)).not.toThrow();
    expect(() => validateBbox({ ...b, west: b.east, east: b.west })).toThrow(/west/);
    expect(() => validateBbox({ ...b, south: b.north, north: b.south })).toThrow(/south/);
    expect(() => validateBbox({ ...b, north: 91 })).toThrow(/north/);
    expect(() => validateBbox({ ...b, east: 181 })).toThrow(/east/);
  });

  it("distanceM: 1 degree of latitude is about 111 km; same point is 0", () => {
    expect(distanceM(23, 90, 24, 90)).toBeGreaterThan(110_000);
    expect(distanceM(23, 90, 24, 90)).toBeLessThan(112_000);
    expect(distanceM(23.77, 90.36, 23.77, 90.36)).toBe(0);
  });
});
