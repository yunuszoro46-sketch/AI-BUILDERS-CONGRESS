import { describe, expect, it } from "vitest";
import sample from "./__fixtures__/usgs-feed-sample.json";
import { distanceKm, filterByMinMag, magnitudeBand, parseUsgsFeed, type Quake } from "./quakes";

// W2: the USGS GeoJSON summary feed, parsed and checked before anything reaches a screen.
// The fixture is hand-written in the USGS format (the sandbox could not reach USGS); its events are not real.

describe("parseUsgsFeed", () => {
  const parsed = parseUsgsFeed(sample)!;

  it("keeps only well-formed events and counts the rest as skipped", () => {
    expect(parsed.quakes.map((q) => q.id)).toEqual(["test0002", "test0001", "test0003"]);
    // null magnitude, impossible latitude, duplicate id, not an earthquake
    expect(parsed.skipped).toBe(4);
  });

  it("maps a feature to a Quake with ISO time, depth and the event page", () => {
    const q = parsed.quakes.find((x) => x.id === "test0001") as Quake;
    expect(q).toEqual({
      id: "test0001",
      mag: 4.6,
      place: "TEST 40 km SSE of Sylhet, Bangladesh",
      time: new Date(1793696400000).toISOString(),
      lat: 24.55,
      lon: 92.02,
      depth_km: 35.2,
      url: "https://earthquake.usgs.gov/earthquakes/eventpage/test0001",
    });
  });

  it("sorts newest first", () => {
    const times = parsed.quakes.map((q) => Date.parse(q.time));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it("a missing place stays null (the screen says so), never invented", () => {
    expect(parsed.quakes.find((q) => q.id === "test0003")?.place).toBeNull();
  });

  it("drops any link that is not a USGS https page", () => {
    const body = structuredClone(sample);
    body.features[0].properties.url = "javascript:alert(1)";
    expect(parseUsgsFeed(body)!.quakes.find((q) => q.id === "test0001")?.url).toBeNull();
  });

  it("anything that is not a FeatureCollection is null, never a throw", () => {
    for (const bad of [null, undefined, 42, "x", [], {}, { type: "Feature" }, { type: "FeatureCollection", features: "no" }]) {
      expect(parseUsgsFeed(bad)).toBeNull();
    }
  });

  it("caps the number of events kept", () => {
    const many = { type: "FeatureCollection", features: Array.from({ length: 3000 }, (_, i) => ({ ...sample.features[0], id: `x${i}` })) };
    expect(parseUsgsFeed(many)!.quakes.length).toBe(2000);
  });
});

describe("magnitudeBand", () => {
  it("five bands: below 3, 3-4, 4-5, 5-6, 6 and above", () => {
    expect([2.5, 2.99, 3, 3.9, 4, 4.99, 5, 5.9, 6, 7.8].map(magnitudeBand)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });
});

describe("filterByMinMag", () => {
  it("keeps events at or above the minimum; null keeps all", () => {
    const q = parseUsgsFeed(sample)!.quakes;
    expect(filterByMinMag(q, 4).map((x) => x.id)).toEqual(["test0002", "test0001"]);
    expect(filterByMinMag(q, null)).toHaveLength(3);
  });
});

describe("distanceKm", () => {
  it("Dhaka to Chattogram is about 213 km", () => {
    expect(distanceKm({ lat: 23.8103, lon: 90.4125 }, { lat: 22.3569, lon: 91.7832 })).toBeCloseTo(213, -1);
  });
  it("zero for the same point", () => {
    expect(distanceKm({ lat: 23.8, lon: 90.4 }, { lat: 23.8, lon: 90.4 })).toBe(0);
  });
});
