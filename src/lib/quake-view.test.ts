import { describe, expect, it } from "vitest";
import sample from "./__fixtures__/usgs-feed-sample.json";
import { MAG_FILTERS, dayLabel, dhakaDateTime, hhmmDhaka, magToken, utcDateTime } from "./quake-view";
import { parseQuakeFeedWire, parseUsgsFeed, USGS_FEED_URL } from "./quakes";

// W2: what the /quakes page trusts. A copy read from this device's storage or from /api/quakes is checked again before
// it is shown; a bad copy is treated as "no copy", never as "no earthquakes" (invariant 10).

const good = () => ({
  source: "USGS",
  source_url: USGS_FEED_URL,
  fetched_at: "2026-11-03T10:00:00.000Z",
  stale: false,
  quakes: parseUsgsFeed(sample)!.quakes,
});

describe("parseQuakeFeedWire", () => {
  it("accepts a well-formed body unchanged", () => {
    expect(parseQuakeFeedWire(good())).toEqual(good());
  });

  it("a body that is not a USGS feed is null, never a throw", () => {
    for (const bad of [null, undefined, 42, "x", [], {}, { ...good(), source: "EMSC" }, { ...good(), quakes: "no" }, { ...good(), fetched_at: "never" }, { ...good(), fetched_at: 5 }]) {
      expect(parseQuakeFeedWire(bad)).toBeNull();
    }
  });

  it("an error body from the API is not a feed", () => {
    expect(parseQuakeFeedWire({ error: "feed_unavailable" })).toBeNull();
  });

  it("a missing stale flag means not stale; any other non-boolean is refused", () => {
    const { stale: _omit, ...rest } = good();
    void _omit;
    expect(parseQuakeFeedWire(rest)?.stale).toBe(false);
    expect(parseQuakeFeedWire({ ...good(), stale: "yes" })).toBeNull();
  });

  it("drops a malformed event and keeps the rest", () => {
    const body = good();
    const quakes = [...body.quakes, { id: "broken", mag: "big" }, null, 7];
    const wire = parseQuakeFeedWire({ ...body, quakes })!;
    expect(wire.quakes.map((q) => q.id)).toEqual(body.quakes.map((q) => q.id));
  });

  it("drops a link that is not a USGS https page", () => {
    const body = good();
    const quakes = body.quakes.map((q, i) => (i === 0 ? { ...q, url: "javascript:alert(1)" } : q));
    expect(parseQuakeFeedWire({ ...body, quakes })!.quakes[0].url).toBeNull();
  });
});

describe("hhmmDhaka", () => {
  it("shows HH:MM in Asia/Dhaka (UTC+6)", () => {
    expect(hhmmDhaka("2026-11-03T10:00:00.000Z")).toBe("16:00");
    expect(hhmmDhaka("2026-11-03T18:30:00Z")).toBe("00:30");
  });
  it("a time that cannot be read is null, never an invented one", () => {
    expect(hhmmDhaka("not a time")).toBeNull();
    expect(hhmmDhaka("")).toBeNull();
  });
});

describe("magToken and MAG_FILTERS", () => {
  it("maps a magnitude to its band token", () => {
    expect([2.5, 3, 4.2, 5.5, 6.1].map(magToken)).toEqual(["--qs-mag-1", "--qs-mag-2", "--qs-mag-3", "--qs-mag-4", "--qs-mag-5"]);
  });
  it("the filter chips are All, 3+, 4+, 5+, 6+", () => {
    expect(MAG_FILTERS).toEqual([null, 3, 4, 5, 6]);
  });
});

// W3: the detail page's time and day labels. Dhaka time first, UTC alongside, never a guess.

describe("W3 date labels", () => {
  it("origin time in Dhaka and in UTC", () => {
    expect(dhakaDateTime("2026-11-03T18:05:00.000Z")).toBe("4 Nov 2026, 00:05");
    expect(utcDateTime("2026-11-03T18:05:00.000Z")).toBe("3 Nov 2026, 18:05");
  });
  it("an unreadable time is null", () => {
    expect(dhakaDateTime("never")).toBeNull();
    expect(utcDateTime("never")).toBeNull();
  });
  it("a chart day label from YYYY-MM-DD", () => {
    expect(dayLabel("2026-11-04")).toBe("4 Nov");
    expect(dayLabel("bad")).toBeNull();
  });
});
