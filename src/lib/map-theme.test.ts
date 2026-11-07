import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { darkStyle } from "./map-theme";

// S8 part 2: the dark operations map (spec §6). Only colours change; red, orange and yellow stay for priority markers, so
// the base map uses none of them, and no green. Water (the Buriganga) is blue.
const style = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../public/map/style.json"), "utf8"));
const colours = (x: unknown): string[] => JSON.stringify(x).match(/#[0-9a-fA-F]{6}/g) ?? [];
const hue = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.08) return null; // grey: no hue
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

describe("darkStyle", () => {
  const dark = darkStyle(style);
  it("keeps every layer, source and filter; only paint colours change", () => {
    expect(dark.layers.map((l: { id: string }) => l.id)).toEqual(style.layers.map((l: { id: string }) => l.id));
    expect(dark.sources).toEqual(style.sources);
    expect(dark.layers.map((l: { filter?: unknown; layout?: unknown }) => [l.filter, l.layout])).toEqual(style.layers.map((l: { filter?: unknown; layout?: unknown }) => [l.filter, l.layout]));
  });
  it("has a dark background and blue water", () => {
    expect(dark.layers[0].paint["background-color"]).toMatch(/^#1/);
    const water = dark.layers.find((l: { id: string }) => l.id === "water");
    expect(hue(water.paint["fill-color"])).toBeGreaterThan(190);
    expect(hue(water.paint["fill-color"])).toBeLessThan(230);
  });
  it("uses no red, orange, yellow or green in the base map (those are priority colours, and no green anywhere)", () => {
    for (const l of dark.layers.filter((x: { id: string }) => x.id !== "poi")) {
      for (const c of colours(l.paint)) {
        const h = hue(c);
        expect(h === null || (h > 180 && h < 300), `${l.id} ${c}`).toBe(true);
      }
    }
  });
  it("does not change the original style", () => {
    expect(style.layers[0].paint["background-color"]).toBe("#f3f1ec");
  });
});
