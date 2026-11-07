import { describe, expect, it } from "vitest";
import { mapBuildDate, parseMapBuild } from "./map-build";
import { UI_KEYS } from "./strings";
import build from "../../public/map/areas/old-dhaka/build.json";

describe("map build info (T05)", () => {
  it("formats the build date as YYYY-MM-DD from built_at", () => {
    expect(mapBuildDate({ built_at: "2026-11-02T20:03:23Z" })).toBe("2026-11-02");
  });
  it("parses the real build.json", () => {
    const b = parseMapBuild(build);
    expect(b?.built_at).toBe(build.built_at);
  });
  it("rejects bad input with null, never throws", () => {
    expect(parseMapBuild(null)).toBeNull();
    expect(parseMapBuild({})).toBeNull();
    expect(parseMapBuild({ built_at: "not a date" })).toBeNull();
    expect(mapBuildDate({ built_at: "garbage" })).toBeNull();
  });
  it("has a map_built UI label", () => {
    expect(UI_KEYS).toContain("map_built");
  });
});
