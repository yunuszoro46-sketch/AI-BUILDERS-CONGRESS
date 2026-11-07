import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_AREA_ID, areaFiles, styleForArea } from "./areas";

// T04/T05: the map must render with no network. Every URL in the style is local, the glyphs are on
// disk, and tile labels are English only (plan B5: Bangla goes in HTML markers, never in tiles).

const root = path.resolve(import.meta.dirname, "../..");
const stylePath = path.join(root, "public/map/style.json");
const style = JSON.parse(fs.readFileSync(stylePath, "utf8"));
const raw = fs.readFileSync(stylePath, "utf8");

// The layers data/osm-to-geojson.py writes into the tile pack.
const SOURCE_LAYERS = ["roads", "buildings", "water", "green", "pois", "places"];

type Layer = {
  id: string;
  type: string;
  source?: string;
  "source-layer"?: string;
  layout?: Record<string, unknown>;
};
const layers: Layer[] = style.layers;

describe("public/map/style.json is self-contained", () => {
  it("references nothing over the network", () => {
    expect(raw).not.toMatch(/https?:\/\//);
  });

  it("loads glyphs from /map/glyphs", () => {
    expect(style.glyphs).toBe("/map/glyphs/{fontstack}/{range}.pbf");
  });

  it("has no sprite (icons are HTML markers or circle layers)", () => {
    expect(style.sprite).toBeUndefined();
  });

  it("has exactly one vector source, the local pmtiles pack of the default area", () => {
    const sources = Object.values(style.sources) as { type: string; url?: string }[];
    expect(sources).toHaveLength(1);
    expect(sources[0].type).toBe("vector");
    expect(sources[0].url).toBe(areaFiles(DEFAULT_AREA_ID).tiles);
  });

  // S8a: the map loads the selected area's pack; everything else in the style stays the same.
  it("styleForArea points the one source at that area's pack and changes nothing else", () => {
    const s = styleForArea(style, "shyamoli");
    expect(s.sources.area.url).toBe("pmtiles:///map/areas/shyamoli/area.pmtiles");
    expect({ ...s, sources: undefined }).toEqual({ ...style, sources: undefined });
    expect(style.sources.area.url).toBe(areaFiles(DEFAULT_AREA_ID).tiles); // the original is not changed
  });

  it("every layer points at a source layer the build script produces", () => {
    for (const l of layers) {
      if (l.type === "background") continue;
      expect(SOURCE_LAYERS, `${l.id}: ${l["source-layer"]}`).toContain(l["source-layer"]);
    }
  });

  it("every font a symbol layer asks for exists on disk, at least the 0-255 range", () => {
    const fonts = new Set<string>();
    for (const l of layers) {
      if (l.type !== "symbol") continue;
      const tf = l.layout?.["text-font"];
      expect(Array.isArray(tf), `${l.id} has no text-font`).toBe(true);
      for (const f of tf as string[]) fonts.add(f);
    }
    expect(fonts.size).toBeGreaterThan(0);
    for (const f of fonts) {
      const file = path.join(root, "public/map/glyphs", f, "0-255.pbf");
      expect(fs.existsSync(file), `${file} missing`).toBe(true);
    }
  });

  it("labels use the English-only `label` field, never raw `name` (plan B5)", () => {
    for (const l of layers) {
      if (l.type !== "symbol") continue;
      expect(JSON.stringify(l.layout?.["text-field"]), l.id).toBe(JSON.stringify(["get", "label"]));
    }
  });

  it("says in its name that labels are English", () => {
    expect(style.name).toMatch(/English labels only/);
  });
});
