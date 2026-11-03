import { describe, expect, it } from "vitest";
import sample from "./__fixtures__/usgs-feed-sample.json";
import { dhakaDay, findQuake, quakeStats, STATS_DAYS } from "./quake-stats";
import { parseQuakeFeedWire, parseUsgsFeed, trimToDays, USGS_FEED_URL, type Quake } from "./quakes";

// W3: the 14-day statistics and the detail lookup. Pure, no I/O, deterministic. Days are Asia/Dhaka calendar days
// (UTC+6, no daylight saving). The window ends when the copy was fetched, not at the device clock, so an old copy never
// shows empty recent days as if nothing had happened.

const q = (id: string, mag: number, time: string): Quake => ({ id, mag, time, place: null, lat: 23.8, lon: 90.4, depth_km: 10, url: null });

describe("dhakaDay", () => {
  it("uses the Dhaka calendar: 17:59 UTC is still the same day, 18:00 UTC is the next", () => {
    expect(dhakaDay("2026-11-03T17:59:59.999Z")).toBe("2026-11-03");
    expect(dhakaDay("2026-11-03T18:00:00.000Z")).toBe("2026-11-04");
  });
  it("an unreadable time is null", () => {
    expect(dhakaDay("never")).toBeNull();
  });
});

describe("quakeStats", () => {
  const fetched = "2026-11-04T06:00:00.000Z"; // 12:00 in Dhaka on 4 Nov

  it("14 days ending on the fetch day, oldest first, zeros kept", () => {
    const s = quakeStats([], fetched)!;
    expect(STATS_DAYS).toBe(14);
    expect(s.byDay).toHaveLength(14);
    expect(s.byDay[0].day).toBe("2026-10-22");
    expect(s.byDay[13].day).toBe("2026-11-04");
    expect(s.byDay.every((d) => d.count === 0)).toBe(true);
    expect(s.total).toBe(0);
    expect(s.byBand.map((b) => b.count)).toEqual([0, 0, 0, 0, 0]);
  });

  it("counts by day on the Dhaka calendar, including the boundaries", () => {
    const s = quakeStats(
      [
        q("a", 4, "2026-11-03T18:00:00.000Z"), // 4 Nov 00:00 Dhaka
        q("b", 4, "2026-11-03T17:59:00.000Z"), // 3 Nov 23:59 Dhaka
        q("c", 4, "2026-10-21T18:00:00.000Z"), // 22 Oct 00:00 Dhaka, first day of the window
        q("d", 4, "2026-10-21T17:59:00.000Z"), // 21 Oct, outside
        q("e", 4, "2026-11-04T07:00:00.000Z"), // after the fetch time: cannot be in this copy, ignored
      ],
      fetched,
    )!;
    const by = Object.fromEntries(s.byDay.map((d) => [d.day, d.count]));
    expect(by["2026-11-04"]).toBe(1);
    expect(by["2026-11-03"]).toBe(1);
    expect(by["2026-10-22"]).toBe(1);
    expect(by["2026-10-21"]).toBeUndefined();
    expect(s.total).toBe(3);
  });

  it("counts by magnitude band, at the band edges", () => {
    const at = "2026-11-04T05:00:00.000Z";
    const s = quakeStats([2.5, 2.99, 3, 4.99, 5, 6, 7.8].map((m, i) => q(`m${i}`, m, at)), fetched)!;
    expect(s.byBand.map((b) => [b.label, b.count])).toEqual([["below 3", 2], ["3–4", 1], ["4–5", 1], ["5–6", 1], ["6 and above", 2]]);
    expect(s.byBand.reduce((n, b) => n + b.count, 0)).toBe(s.total);
  });

  it("gives the window it covers, for the text summary", () => {
    const s = quakeStats([], fetched)!;
    expect(s.from).toBe("2026-10-22");
    expect(s.to).toBe("2026-11-04");
  });

  it("an unreadable fetch time gives null, not a guess", () => {
    expect(quakeStats([], "never")).toBeNull();
  });
});

describe("trimToDays (server keeps the last 14 days of the month feed)", () => {
  it("keeps events within 14 days before the end time, drops older ones", () => {
    const end = Date.parse("2026-11-04T00:00:00.000Z");
    const kept = trimToDays([q("new", 3, "2026-11-03T00:00:00.000Z"), q("edge", 3, "2026-10-21T00:00:00.000Z"), q("old", 3, "2026-10-20T23:59:59.000Z")], end, 14);
    expect(kept.map((x) => x.id)).toEqual(["new", "edge"]);
  });
  it("parseUsgsFeed reports the feed's own generated time", () => {
    expect(parseUsgsFeed(sample)!.generatedMs).toBe(1793700000000);
    const noMeta = structuredClone(sample) as Record<string, unknown>;
    delete noMeta.metadata;
    expect(parseUsgsFeed(noMeta)!.generatedMs).toBeNull();
  });
  it("the server fetches the month feed", () => {
    expect(USGS_FEED_URL).toBe("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_month.geojson");
  });
});

describe("findQuake", () => {
  const feed = parseQuakeFeedWire({ source: "USGS", source_url: USGS_FEED_URL, fetched_at: "2026-11-03T10:00:00.000Z", quakes: parseUsgsFeed(sample)!.quakes })!;
  it("finds an earthquake by id in the copy", () => {
    expect(findQuake(feed, "test0001")?.mag).toBe(4.6);
  });
  it("an unknown id, an empty id or no copy is null", () => {
    expect(findQuake(feed, "nope")).toBeNull();
    expect(findQuake(feed, "")).toBeNull();
    expect(findQuake(null, "test0001")).toBeNull();
  });
  it("a missing place and a missing link stay null in the copy", () => {
    const e = findQuake(feed, "test0003")!;
    expect(e.place).toBeNull();
  });
});
