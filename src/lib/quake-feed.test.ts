import { describe, expect, it, vi } from "vitest";
import sample from "./__fixtures__/usgs-feed-sample.json";
import { createQuakeFeed } from "./quake-feed";

// W2: the gateway fetches the USGS feed, keeps the last good copy, and never throws.
// Invariant 10: a failed fetch is "stale", never "no earthquakes".

const ok = () => new Response(JSON.stringify(sample), { status: 200 });
const clock = (start = Date.parse("2026-11-03T10:00:00Z")) => {
  let t = start;
  return { now: () => new Date(t), advance: (ms: number) => { t += ms; } };
};

describe("createQuakeFeed", () => {
  it("first success: quakes, source, fetched_at, not stale", async () => {
    const c = clock();
    const feed = createQuakeFeed({ fetchImpl: vi.fn(async () => ok()), now: c.now });
    const r = await feed.get();
    expect(r.stale).toBe(false);
    expect(r.feed).toMatchObject({ source: "USGS", fetched_at: "2026-11-03T10:00:00.000Z" });
    expect(r.feed!.source_url).toMatch(/^https:\/\/earthquake\.usgs\.gov\//);
    expect(r.feed!.quakes).toHaveLength(3);
  });

  it("W3: keeps only the last 14 days before the feed was generated (the month feed is trimmed on the server)", async () => {
    const body = structuredClone(sample);
    const old = structuredClone(body.features[0]);
    old.id = "old15d";
    old.properties.time = body.metadata.generated - 15 * 86_400_000;
    body.features.push(old);
    const feed = createQuakeFeed({ fetchImpl: vi.fn(async () => new Response(JSON.stringify(body))), now: clock().now });
    const r = await feed.get();
    expect(r.feed!.quakes.map((q) => q.id)).not.toContain("old15d");
    expect(r.feed!.quakes).toHaveLength(3);
  });

  it("never fetched and the fetch fails: no feed, stale, no throw", async () => {
    const feed = createQuakeFeed({ fetchImpl: vi.fn(async () => { throw new TypeError("fetch failed"); }), now: clock().now });
    expect(await feed.get()).toEqual({ feed: null, stale: true });
  });

  it("a later failure keeps the last good copy and its original fetched_at, marked stale", async () => {
    const c = clock();
    const fetchImpl = vi.fn(async () => ok());
    const feed = createQuakeFeed({ fetchImpl, now: c.now, minIntervalMs: 60_000 });
    await feed.get();
    fetchImpl.mockImplementation(async () => new Response("bad gateway", { status: 502 }));
    c.advance(61_000);
    const r = await feed.get();
    expect(r.stale).toBe(true);
    expect(r.feed!.fetched_at).toBe("2026-11-03T10:00:00.000Z");
    expect(r.feed!.quakes).toHaveLength(3);
  });

  it("a body that is not a feed counts as a failure", async () => {
    const feed = createQuakeFeed({ fetchImpl: vi.fn(async () => new Response("{\"type\":\"nope\"}")), now: clock().now });
    expect((await feed.get()).feed).toBeNull();
  });

  it("asks USGS at most once per interval, and shares one fetch between concurrent callers", async () => {
    const c = clock();
    const fetchImpl = vi.fn(async () => ok());
    const feed = createQuakeFeed({ fetchImpl, now: c.now, minIntervalMs: 60_000 });
    await Promise.all([feed.get(), feed.get(), feed.get()]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    c.advance(30_000);
    await feed.get();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    c.advance(31_000);
    await feed.get();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("a failed attempt also waits for the interval (no hammering a dead feed)", async () => {
    const c = clock();
    const fetchImpl = vi.fn(async () => { throw new TypeError("offline"); });
    const feed = createQuakeFeed({ fetchImpl, now: c.now, minIntervalMs: 60_000 });
    await feed.get();
    await feed.get();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("gives up after the timeout", async () => {
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("timeout", "TimeoutError")));
    }));
    const feed = createQuakeFeed({ fetchImpl, now: clock().now, timeoutMs: 20 });
    expect(await feed.get()).toEqual({ feed: null, stale: true });
  });
});
