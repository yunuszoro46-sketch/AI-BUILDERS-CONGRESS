import { afterEach, describe, expect, it, vi } from "vitest";
import sample from "@/lib/__fixtures__/usgs-feed-sample.json";
import { resetQuakeFeedForTests } from "@/lib/quake-feed";
import { GET, OPTIONS, POST } from "./quakes/route";

// GET /api/quakes: the latest earthquakes from USGS via the gateway. No PIN, never cached, never 500.

afterEach(() => { vi.unstubAllGlobals(); resetQuakeFeedForTests(); });

describe("GET /api/quakes", () => {
  it("answers the feed with source, fetched_at and stale=false, no-store", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(sample))));
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toMatchObject({ source: "USGS", stale: false });
    expect(typeof body.fetched_at).toBe("string");
    expect(body.quakes).toHaveLength(3);
  });

  it("feed unreachable and nothing kept: 503 feed_unavailable, not an empty list", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({ error: "feed_unavailable" });
    expect(body.quakes).toBeUndefined();
  });

  it("other methods answer 405", async () => {
    const res = await POST();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
    expect((await OPTIONS()).headers.get("allow")).toBe("GET, HEAD, OPTIONS");
  });
});
