import { describe, expect, it } from "vitest";
import { ACCURACY_BANNER_M, accuracyBannerNeeded, circlePolygon, fixFromPosition, manualFix, type Fix } from "./location";
import { distanceM } from "./areas";

// T04 (plan item 4, "Location honesty"): accuracy circle always, banner over 100 m, manual pin
// when there is no fix. Pure helpers; the map component only draws what these return.

describe("accuracyBannerNeeded", () => {
  it("is false at 100 m and below, true above (plan: banner over 100 m)", () => {
    expect(ACCURACY_BANNER_M).toBe(100);
    expect(accuracyBannerNeeded(0)).toBe(false);
    expect(accuracyBannerNeeded(99.9)).toBe(false);
    expect(accuracyBannerNeeded(100)).toBe(false);
    expect(accuracyBannerNeeded(100.1)).toBe(true);
    expect(accuracyBannerNeeded(2500)).toBe(true);
  });

  it("treats an unknown accuracy as needing the banner, never as precise", () => {
    expect(accuracyBannerNeeded(null)).toBe(true);
    expect(accuracyBannerNeeded(Number.NaN)).toBe(true);
    expect(accuracyBannerNeeded(-5)).toBe(true);
  });
});

describe("circlePolygon", () => {
  const lat = 23.7691;
  const lon = 90.3668;

  it("is a closed GeoJSON Polygon ring with the requested number of steps", () => {
    const poly = circlePolygon(lat, lon, 50, 32);
    expect(poly.type).toBe("Polygon");
    const ring = poly.coordinates[0];
    expect(ring).toHaveLength(33);
    expect(ring[0]).toEqual(ring[32]);
  });

  it("every vertex is the requested distance from the centre, in metres, within 0.5%", () => {
    for (const r of [5, 50, 120, 1500]) {
      const ring = circlePolygon(lat, lon, r).coordinates[0];
      for (const [x, y] of ring) {
        const d = distanceM(lat, lon, y, x);
        expect(Math.abs(d - r) / r).toBeLessThan(0.005);
      }
    }
  });

  it("coordinates are [lon, lat] (GeoJSON order), not [lat, lon]", () => {
    const [x, y] = circlePolygon(lat, lon, 50).coordinates[0][0];
    expect(x).toBeCloseTo(lon, 2);
    expect(y).toBeCloseTo(lat, 2);
  });

  it("a zero or negative radius still gives a valid tiny ring rather than throwing", () => {
    expect(circlePolygon(lat, lon, 0).coordinates[0].length).toBeGreaterThan(3);
    expect(circlePolygon(lat, lon, -10).coordinates[0].length).toBeGreaterThan(3);
  });
});

describe("fixFromPosition (browser GeolocationPosition to a Fix)", () => {
  const pos = {
    coords: { latitude: 23.77, longitude: 90.36, accuracy: 12.4, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
    timestamp: Date.UTC(2026, 10, 3, 9, 0, 0),
  };

  it("copies lat, lon and accuracy, stamps captured_at from the position's own timestamp, source gnss", () => {
    const fix: Fix = fixFromPosition(pos);
    expect(fix).toEqual({ lat: 23.77, lon: 90.36, accuracy_m: 12.4, captured_at: "2026-11-03T09:00:00.000Z", source: "gnss" });
  });

  it("does not round away precision", () => {
    expect(fixFromPosition({ ...pos, coords: { ...pos.coords, latitude: 23.7712345678 } }).lat).toBe(23.7712345678);
  });

  it("an absent or NaN accuracy becomes null, not 0 (0 would claim a perfect fix)", () => {
    expect(fixFromPosition({ ...pos, coords: { ...pos.coords, accuracy: Number.NaN } }).accuracy_m).toBeNull();
    expect(fixFromPosition({ ...pos, coords: { ...pos.coords, accuracy: undefined as unknown as number } }).accuracy_m).toBeNull();
  });
});

describe("manualFix (long-press pin)", () => {
  it("has source manual, no accuracy, and captured_at from the clock it is given", () => {
    const fix = manualFix(23.7691, 90.3668, new Date(Date.UTC(2026, 10, 3, 9, 5, 0)));
    expect(fix).toEqual({ lat: 23.7691, lon: 90.3668, accuracy_m: null, captured_at: "2026-11-03T09:05:00.000Z", source: "manual" });
  });

  it("refuses coordinates that are not on Earth", () => {
    expect(() => manualFix(91, 0, new Date())).toThrow();
    expect(() => manualFix(0, 181, new Date())).toThrow();
    expect(() => manualFix(Number.NaN, 0, new Date())).toThrow();
  });
});
