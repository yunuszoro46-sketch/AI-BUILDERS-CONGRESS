import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AREAS, DEFAULT_AREA_ID, DEMO_AREAS, OPS_DEFAULT_AREA_ID, areaAt, areaById, areaFiles, citizenArea, openingCenter, areaOrDefault, bboxCenter, distanceM, isInsideBbox, opsAreaOrDefault, validateBbox, type Bbox } from "./areas";

// S8a (Plan v9): any area. Each area is data/areas/<id>.json, built by `npm run area -- <id>` into
// public/map/areas/<id>/. Old Dhaka (Buriganga riverfront) is the main demo area; Shyamoli, the first area (chosen from
// OpenStreetMap on 3 Nov 2026), is kept as the second, to prove any area works. Every check runs for every area.

const root = path.resolve(import.meta.dirname, "../..");
const readJson = (p: string) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const facilitiesJson = readJson("data/facilities.json");
// Area files are <id>.json; derived files (cells, cell features, a flood model) are <id>.<kind>.json(on).
const areaFilesOnDisk = fs.readdirSync(path.join(root, "data/areas")).filter((f) => /^[a-z0-9-]+\.json$/.test(f)).map((f) => f.replace(/\.json$/, "")).sort();

describe("the area registry", () => {
  it("lists every data/areas/*.json file, once, and nothing else", () => {
    expect(AREAS.map((a) => a.id).sort()).toEqual(areaFilesOnDisk);
    expect(new Set(AREAS.map((a) => a.id)).size).toBe(AREAS.length);
  });
  it("Old Dhaka is the default; Shyamoli is kept as the second area", () => {
    expect(DEFAULT_AREA_ID).toBe("old-dhaka");
    expect(areaById("old-dhaka")?.name).toMatch(/Old Dhaka/);
    expect(areaById("shyamoli")?.name).toBe("Shyamoli");
  });
  it("F1 (owner, 7 Nov): /ops opens on Feni, the main flood area; Old Dhaka stays selectable; Shyamoli stays in code but leaves the demo", () => {
    expect(OPS_DEFAULT_AREA_ID).toBe("feni");
    expect(DEMO_AREAS.map((a) => a.id)).toEqual(["feni", "old-dhaka"]);
    expect(areaById("shyamoli")).toBeDefined();
    expect(opsAreaOrDefault(null).id).toBe("feni");
    expect(opsAreaOrDefault("old-dhaka").id).toBe("old-dhaka");
    expect(opsAreaOrDefault("shyamoli").id).toBe("feni");
    expect(opsAreaOrDefault("mirpur").id).toBe("feni");
  });
  it("the /ops opening zoom starts over Dhaka for a Dhaka area, over the area itself for one far away (Feni)", () => {
    expect(openingCenter(areaById("old-dhaka")!)).toEqual([90.4, 23.78]);
    expect(openingCenter(areaById("feni")!)).toEqual([91.406, 23.0178]);
  });
  it("/report (owner, 7 Nov): the citizen's own area from their location; otherwise the server's DEMO_AREA; otherwise the default", () => {
    expect(citizenArea({ lat: 23.012, lon: 91.40 }, "old-dhaka").id).toBe("feni");
    expect(citizenArea({ lat: 23.712, lon: 90.405 }, "feni").id).toBe("old-dhaka");
    expect(citizenArea({ lat: 22.3, lon: 91.8 }, "feni").id).toBe("feni"); // located, but in no area: the demo area
    expect(citizenArea(null, "feni").id).toBe("feni");
    expect(citizenArea(null, undefined).id).toBe("old-dhaka");
    expect(citizenArea(null, "mirpur").id).toBe("old-dhaka");
  });
  it("an unknown id is not an area; areaOrDefault falls back to the default", () => {
    expect(areaById("mirpur")).toBeUndefined();
    expect(areaOrDefault("mirpur").id).toBe("old-dhaka");
    expect(areaOrDefault(null).id).toBe("old-dhaka");
    expect(areaOrDefault("shyamoli").id).toBe("shyamoli");
  });
  it("areaAt finds the area holding a point, else the default (S8b: the citizen's team map)", () => {
    expect(areaAt(23.769, 90.366).id).toBe("shyamoli");
    expect(areaAt(23.712, 90.405).id).toBe("old-dhaka");
    expect(areaAt(23.9, 90.5).id).toBe("old-dhaka");
  });
  it("the built files live under /map/areas/<id>/", () => {
    expect(areaFiles("old-dhaka")).toEqual({ tiles: "pmtiles:///map/areas/old-dhaka/area.pmtiles", build: "/map/areas/old-dhaka/build.json", graph: "/map/areas/old-dhaka/graph.json", landmarks: "/map/areas/old-dhaka/landmarks.json" });
  });
});

describe.each(areaFilesOnDisk)("data/areas/%s.json and its build", (id) => {
  const json = readJson(`data/areas/${id}.json`);
  const build = readJson(`public/map/areas/${id}/build.json`);
  const graph = readJson(`public/map/areas/${id}/graph.json`);
  const area = areaById(id)!;

  it("has an id, a name, a Bangla name and a bbox in west, south, east, north order", () => {
    expect(json.id).toBe(id);
    expect(typeof json.name).toBe("string");
    expect(typeof json.name_bn).toBe("string");
    expect(Object.keys(json.bbox).sort()).toEqual(["east", "north", "south", "west"]);
    expect(area.bbox).toEqual(json.bbox);
  });
  it("is inside Bangladesh and a neighbourhood: each side 1 to 3 km (F1: Feni is outside Dhaka)", () => {
    const b: Bbox = json.bbox;
    expect(b.south).toBeGreaterThan(20.5);
    expect(b.north).toBeLessThan(26.7);
    expect(b.west).toBeGreaterThan(88);
    expect(b.east).toBeLessThan(92.7);
    const widthM = distanceM(b.south, b.west, b.south, b.east);
    const heightM = distanceM(b.south, b.west, b.north, b.west);
    for (const side of [widthM, heightM]) {
      expect(side).toBeGreaterThan(1000);
      expect(side).toBeLessThan(3000);
    }
  });
  it("records how it was chosen and the OSM extract timestamp (filled by npm run area)", () => {
    expect(json.chosen_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof json.chosen_how).toBe("string");
    expect(json.osm_extract_timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(fs.existsSync(path.join(root, `data/areas/${id}.osm.pbf`))).toBe(true);
  });
  it("its map pack, build record and graph agree with the area", () => {
    expect(fs.statSync(path.join(root, `public/map/areas/${id}/area.pmtiles`)).size).toBeGreaterThan(10_000);
    expect(build.area).toBe(id);
    expect(build.bbox).toEqual(json.bbox);
    expect(build.osm_extract_timestamp).toBe(json.osm_extract_timestamp);
    expect(graph.area).toBe(id);
    expect(graph.osm_extract_timestamp).toBe(json.osm_extract_timestamp);
    expect(graph.nodes.length).toBeGreaterThan(300);
    for (const [, lat, lon] of graph.nodes) expect(isInsideBbox(lat, lon, json.bbox)).toBe(true);
  });
});

// S8 part 2, item 9: landmark labels come from OSM, built with the area. Bangla only from OSM itself (name:bn, or a name
// written in Bangla script); never invented.
describe.each(areaFilesOnDisk)("public/map/areas/%s/landmarks.json", (id) => {
  const list = readJson(`public/map/areas/${id}/landmarks.json`) as { name: string; name_bn: string | null; lat: number; lon: number; kind: string }[];
  const json = readJson(`data/areas/${id}.json`);
  it("every landmark is inside the box, has an English name, and Bangla only in Bangla script from OSM", () => {
    for (const l of list) {
      expect(isInsideBbox(l.lat, l.lon, json.bbox), l.name).toBe(true);
      expect(l.name).toMatch(/[A-Za-z]/);
      expect(l.name_bn === null || /[ঀ-৿]/u.test(l.name_bn)).toBe(true);
      expect(["place", "ghat"]).toContain(l.kind);
    }
  });
  it("lists every landmark the area file names", () => {
    for (const name of json.landmarks ?? []) expect(list.map((l) => l.name)).toContain(name);
  });
});

describe("Old Dhaka's landmarks (owner, S8 spec item 9)", () => {
  const list = readJson("public/map/areas/old-dhaka/landmarks.json") as { name: string; name_bn: string | null; kind: string }[];
  it("has Lalbagh Fort, Chawkbazar, Ahsan Manzil and Sadarghat, and the ghats", () => {
    expect(list.map((l) => l.name)).toEqual(expect.arrayContaining(["Lalbagh Fort", "Chawkbazar", "Ahsan Manzil", "Sadar Ghat"]));
    expect(list.filter((l) => l.kind === "ghat").length).toBeGreaterThanOrEqual(3);
    expect(list.find((l) => l.name === "Chawkbazar")?.name_bn).toBe("চকবাজার");
    expect(list.find((l) => l.name === "Ahsan Manzil")?.name_bn).toBeNull(); // OSM has no Bangla name for it here
  });
});

describe("Old Dhaka holds the places the owner named (checked on OSM, 7 Nov 2026)", () => {
  const b = areaById("old-dhaka")!.bbox;
  it.each([
    ["Lalbagh Fort, south-east gate", 23.718, 90.3894],
    ["Chawkbazar", 23.7153, 90.3954],
    ["Babu Bazar bridge (Buriganga 2nd bridge)", 23.7107, 90.4027],
    ["Badamtali Ghat", 23.7086, 90.4037],
    ["Ahsan Manzil (owner, 7 Nov: box widened east)", 23.7086, 90.4062],
    ["Sadarghat river terminal", 23.7058, 90.4093],
  ])("%s is inside", (_name, lat, lon) => {
    expect(isInsideBbox(lat, lon, b)).toBe(true);
  });
});

describe("Feni holds the places named in data/areas/feni.json (checked on OSM, 7 Nov 2026)", () => {
  const b = areaById("feni")!.bbox;
  it.each([
    ["Feni town centre (OSM city node)", 23.0068, 91.3965],
    ["Feni General Hospital", 23.03, 91.4054],
    ["Feni Diabetic Hospital", 23.0129, 91.3977],
    ["Feni Government College", 23.0122, 91.4021],
    ["Feni Govt Girls High School", 23.0107, 91.3979],
  ])("%s is inside", (_name, lat, lon) => {
    expect(isInsideBbox(lat, lon, b)).toBe(true);
  });
  it("its landmarks file has the town, the hospital and the college", () => {
    const list = readJson("public/map/areas/feni/landmarks.json") as { name: string }[];
    expect(list.map((l) => l.name)).toEqual(expect.arrayContaining(["Feni", "Feni General Hospital", "Feni Government College"]));
  });
});

describe("data/facilities.json agrees with Shyamoli (facilities are deferred; S8a keeps them as they are)", () => {
  const list: { id: string; type: string; name: string; lat: number; lon: number; phone: unknown; verified_by: string; verified_on: string; source: string }[] =
    facilitiesJson.facilities;

  it("has 3 hospitals and 2 open spaces (plan item 1; exits come in T14)", () => {
    expect(list.filter((f) => f.type === "hospital")).toHaveLength(3);
    expect(list.filter((f) => f.type === "open_space")).toHaveLength(2);
  });

  const facilityIds: string[] = list.map((f) => f.id);
  it.each(facilityIds)("%s has the required fields and sits inside Shyamoli", (id) => {
    const f = list.find((x) => x.id === id)!;
    expect(typeof f.name).toBe("string");
    expect(f.phone === null || typeof f.phone === "string").toBe(true);
    expect(f.verified_by.length).toBeGreaterThan(0);
    expect(f.verified_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(f.source).toMatch(/OpenStreetMap (node|way|relation)\/\d+/);
    expect(isInsideBbox(f.lat, f.lon, areaById("shyamoli")!.bbox), `${id} is outside Shyamoli`).toBe(true);
  });

  it("ids are unique", () => {
    expect(new Set(list.map((f) => f.id)).size).toBe(list.length);
  });
});

describe("river forecast cell (S9a)", () => {
  it("Old Dhaka names the GloFAS cell of the Buriganga channel, within 5 km, with a note on why; Shyamoli has none", () => {
    const od = areaById("old-dhaka")!;
    expect(od.river).toMatchObject({ lat: 23.675, lon: 90.375 });
    expect(distanceM(od.center.lat, od.center.lon, od.river!.lat, od.river!.lon)).toBeLessThan(5000);
    expect(od.river!.note).toMatch(/Buriganga/);
    expect(areaById("shyamoli")!.river).toBeNull();
  });
  it("Feni names its nearest GloFAS cell, within 5 km, and the note says it is a stream (flood-feed then says it is too small)", () => {
    const f = areaById("feni")!;
    expect(f.river).toMatchObject({ lat: 23.025, lon: 91.425 });
    expect(distanceM(f.center.lat, f.center.lon, f.river!.lat, f.river!.lon)).toBeLessThan(5000);
    expect(f.river!.note).toMatch(/stream/);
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
