# W2 implementation prompt (for Claude Code in VS Code)

> **Historical (4 Nov 2026).** Kept as a record; it does not describe the current system. Current direction: plan v7 in `docs/MASTER-PLAN-v3.md` and `docs/SPEC.md`.

Written 3 Nov 2026 in a cloud session that could not reach the USGS feed (blocked by its network policy).
Paste everything below the line into Claude Code, opened on this repo, on branch `claude/laughing-ride-dtsol9`
(W1 lives there, not on `main` yet). The three test files and the sample feed are at the end of this file.

---

Read `CLAUDE.md`, plan v5 (top of `docs/MASTER-PLAN-v3.md`), `docs/AMENDMENT-PUBLIC-WEB.md` and `design-system/quakeshield/MASTER.md`.
Do task **W2 only** from `docs/TASKS.md` ("Earthquake feed + map/list"). Write the tests first, watch them fail, then implement. Stop at W2's Done-when.

## Already in the repo (do not rebuild)
- `public/map/world.json`: offline world outline (Natural Earth 1:50m, public domain, via world-atlas@2.0.2), built by `data/build-world.mjs`. GeoJSON FeatureCollection of country polygons with `properties.name`. Use it as the earthquake map's basemap so the map draws with no internet.
- `public/map/glyphs/Noto Sans Regular/`: local glyphs. Use `"text-font": ["Noto Sans Regular"]` and glyph URL `/map/glyphs/{fontstack}/{range}.pbf`.
- `openQueue()` in `src/lib/queue.ts` exposes `getMeta(key)` / `setMeta(key, value)` (IndexedDB `meta` store, string values). Do not add a store or bump the IndexedDB version.
- Patterns to copy: `src/app/api/incidents/route.ts` (route shape, 405s, OPTIONS), `src/lib/http.ts` (`json`, `unavailable`, `methodNotAllowed`, `optionsHandler`), `src/app/incidents/useIncidents.ts` (polling hook that never clears on failure), `src/app/map/MapView.tsx` + `tokens.ts` (MapLibre setup, `readToken`), `src/lib/incident-view.ts` `ageText()`.

## Step 1: tests (copy from the end of this file, run, watch them fail)
- `src/lib/__fixtures__/usgs-feed-sample.json`: hand-written sample in the USGS format. Not real events; keep the "TEST" markers.
- `src/lib/quakes.test.ts`, `src/lib/quake-feed.test.ts`, `src/app/api/quakes.test.ts`.
- Then, with network: download the real feed once (`curl -o /tmp/usgs.json https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson`) and check `parseUsgsFeed` on it in a throwaway script: skipped count should be small and explained (mostly non-earthquake types). Do not commit real feed data as a fixture.

## Step 2: `src/lib/quakes.ts` (pure, no I/O; header comment: what it owns, what it must not do, how to extend)
- `export const USGS_FEED_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson"`
- `export type Quake = { id: string; mag: number; place: string | null; time: string /* ISO UTC */; lat: number; lon: number; depth_km: number; url: string | null }`
- `export type QuakeFeed = { source: "USGS"; source_url: string; fetched_at: string; quakes: Quake[] }`
- `parseUsgsFeed(body: unknown): { quakes: Quake[]; skipped: number } | null`
  - `null` unless `body.type === "FeatureCollection"` and `features` is an array. Never throws.
  - Keep a feature only if: `id` is a string of 1–64 chars; `properties.type === "earthquake"`; `mag` is a finite number in [-2, 10]; `time` is a finite number (ms); geometry is a Point with finite `[lon, lat, depth]`, lat in [-90, 90], lon in [-180, 180]. Everything else adds 1 to `skipped`.
  - Duplicate id: keep the first, count the rest as skipped. `place` must be a string of up to 200 chars, else `null`. `url` only if it is a string starting with `https://earthquake.usgs.gov/`, else `null`.
  - Sort newest first. Keep at most 2000.
- `magnitudeBand(mag): 1|2|3|4|5` (below 3, 3–4, 4–5, 5–6, 6 and above).
- `filterByMinMag(quakes, min: number | null)`.
- `distanceKm(a: {lat, lon}, b: {lat, lon})` (haversine, R = 6371).

## Step 3: `src/lib/quake-feed.ts` (server side only)
- `createQuakeFeed({ fetchImpl = fetch, now = () => new Date(), timeoutMs = 5000, minIntervalMs = 60_000 })` returns `{ get(): Promise<{ feed: QuakeFeed | null; stale: boolean }> }`.
  - Fetch `USGS_FEED_URL` with `AbortSignal.timeout(timeoutMs)` and `cache: "no-store"`; check `res.ok`; parse with `parseUsgsFeed`. Success replaces the kept copy (`fetched_at = now()`), and the result is `stale: false`.
  - Any failure (throw, timeout, non-2xx, bad JSON, `null` parse) keeps the last good copy and its original `fetched_at`, with `stale: true`. With no copy: `{ feed: null, stale: true }`. Never throws.
  - At most one attempt per `minIntervalMs`, counted from the last attempt (failed attempts too). Concurrent callers share one in-flight promise.
- A module singleton `quakeFeed` for the route, and `resetQuakeFeedForTests()`.
- Log failures as `[quakeshield] /api/quakes upstream <code>` using `errorCode()` from `http.ts`. Never log the body.

## Step 4: `src/app/api/quakes/route.ts`
- `runtime = "nodejs"`, `dynamic = "force-dynamic"`. `GET` returns `json({ ...feed, stale })`, or `json({ error: "feed_unavailable" }, 503)` when there is no copy. Wrap in try/catch and call `unavailable("/api/quakes", err)` (never 500). 405 for POST/PUT/PATCH/DELETE; OPTIONS lists `GET, HEAD, OPTIONS`. No PIN. The service worker already never caches `/api/*` (invariant 5); do not change `sw.ts`.

## Step 5: tokens and strings
- `src/app/globals.css`: add `--qs-mag-1` … `--qs-mag-5`, the map colours, and their `@theme inline` entries. Values were chosen and checked at 3:1 or better against both land and sea:
  - dark (default): mag 1–5 `#9a86e0 #ad97f0 #c1abff #d6c6ff #ece4ff`; land `#1c2733`; sea `#0f1720`; borders `#3a4b5c`
  - light: mag 1–5 `#8a6fd1 #7650c4 #6236b0 #4e2194 #3a0f73`; land `#f4f1ea`; sea `#d7e3ee`; borders `#b9c2cc`
  - Add a token table row to `design-system/quakeshield/MASTER.md` with these values.
- `src/lib/strings.ts`: add the UI keys below with `bn: null` (Bangla pending, like the rest). No banned words: the existing `ui-strings.test.ts` checks this. Never write "real-time" or "live"; say "latest" / "updated".
  - `nav_quakes` "Earthquakes"; `qk_title` "Recent earthquakes"; `qk_list` "List"; `qk_map` "Map"
  - `qk_source` "Source: {source} · updated {time}"; `qk_scope` "Magnitude 2.5 and above, last 7 days, worldwide"
  - `qk_filter` "Minimum magnitude"; `qk_filter_all` "All"
  - `qk_stale` "No connection to the earthquake feed. Showing the copy from {time} ({age})."
  - `qk_none_yet` "No earthquake data on this device yet. Connect to the internet to load the latest list."
  - `qk_none_match` "No earthquakes of magnitude {mag} or above in this feed."
  - `qk_loading` "Loading the latest earthquakes…"
  - `qk_depth` "Depth {km} km"; `qk_place_unknown` "Location not given by the source"; `qk_open_source` "Open on the USGS site"
  - `qk_distance` "{km} km from you"; `qk_mag_legend` "Circle size and colour show magnitude"
  - `qk_attribution` "Earthquake data: USGS. Map outline: Natural Earth."

## Step 6: `/quakes` page (client)
Files: `src/app/quakes/page.tsx`, `QuakesView.tsx`, `QuakeMap.tsx` (MapLibre, loaded with `dynamic(..., { ssr: false })`), `useQuakes.ts`.
- `useQuakes()`: on mount, read `getMeta("quakes_last")` (JSON of the last API body) and show it right away. Then fetch `/api/quakes` with `cache: "no-store"` every 60 s while the tab is visible. On 200, show it and `setMeta("quakes_last", …)`. On failure or 503, keep what is shown and mark it stale. Never replace a list with an empty one because a fetch failed (invariant 10). Wrap IndexedDB in try/catch; if it fails, the page still works without the saved copy.
- Layout, borrowed from the Sismik reference: a header with the title, a pill **List | Map** toggle and the `qk_source` line. Under it, the magnitude filter as chips (All, 3+, 4+, 5+, 6+) and `qk_scope`.
  - **List** rows: a magnitude badge (the number on its `--qs-mag-N` colour, with readable ink), the place (or `qk_place_unknown`), `ageText(time)`, depth, and distance from you if the browser gives a location (ask only after a tap on "Use my location"; never block the list on it).
  - **Map**: a MapLibre inline style with background = sea, `world.json` as a land fill plus a border line, and quakes as circles. Radius grows with magnitude (e.g. 4 + 3 × band), colour from `--qs-mag-<band>` via `readToken`, white stroke, and the magnitude number as a label from zoom 3. Centre `[90.4, 23.8]`, zoom 3, minZoom 1, maxZoom 8. Clicking a circle shows place, magnitude, time, depth and the source link. Attribution control with `qk_attribution`.
  - States: loading → `qk_loading`; no copy and offline → `qk_none_yet` (never "no earthquakes"); stale copy → a warning strip with `qk_stale`; filter leaves nothing → `qk_none_match`.
- Public pages follow the system light/dark setting (tokens already do this). Touch targets 44 px, visible focus ring, keyboard reachable toggle and filter, `prefers-reduced-motion` respected. No green. Red, orange and yellow are not used for magnitude.
- Do not change `/` (still redirects to `/incidents`; that is W6). No bottom tab bar yet (W6). No detail page or charts (W3).

## Step 7: verify, then stop
1. `npm test` green, then `npm run check` (types, lint, tests, build) green.
2. `npm run build && npm start`, open `http://localhost:3000/quakes`:
   - network on: the list shows the latest quakes, "Source: USGS · updated HH:MM", filter and toggle work, map circles match the list;
   - DevTools → Network → Offline, reload: the saved copy shows with the stale strip and its age;
   - clear site data, stay offline, reload: `qk_none_yet`, not an empty "no earthquakes" list;
   - widths 390 px and 1280 px, light and dark.
3. Screenshots and results into `docs/test-log.md` (say "browser, laptop", not "phone").
4. Tick W2 in `docs/TASKS.md` only after the team lead confirms in the browser.
5. Commit: `W2: USGS earthquake feed, /api/quakes, /quakes list and map with offline copy`.

Rules: no new dependency; do not edit `src/lib/state.ts`; do not change existing chip text; no feature outside W2. If something here conflicts with `CLAUDE.md` or the plan, stop and ask.

---

## Test files (copy exactly)

### `src/lib/__fixtures__/usgs-feed-sample.json`

```json
{
  "type": "FeatureCollection",
  "metadata": {
    "generated": 1793700000000,
    "url": "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson",
    "title": "HAND-WRITTEN TEST SAMPLE in the USGS GeoJSON summary format. Not real earthquakes.",
    "status": 200,
    "api": "1.14.1",
    "count": 7
  },
  "features": [
    { "type": "Feature", "id": "test0001",
      "properties": { "mag": 4.6, "place": "TEST 40 km SSE of Sylhet, Bangladesh", "time": 1793696400000, "updated": 1793697000000, "url": "https://earthquake.usgs.gov/earthquakes/eventpage/test0001", "type": "earthquake", "title": "M 4.6 - TEST" },
      "geometry": { "type": "Point", "coordinates": [92.02, 24.55, 35.2] } },
    { "type": "Feature", "id": "test0002",
      "properties": { "mag": 6.1, "place": "TEST near the coast of Sumatra", "time": 1793699000000, "updated": 1793699500000, "url": "https://earthquake.usgs.gov/earthquakes/eventpage/test0002", "type": "earthquake" },
      "geometry": { "type": "Point", "coordinates": [95.1, 3.2, 10.0] } },
    { "type": "Feature", "id": "test0003",
      "properties": { "mag": 2.7, "place": null, "time": 1793690000000, "url": "https://earthquake.usgs.gov/earthquakes/eventpage/test0003", "type": "earthquake" },
      "geometry": { "type": "Point", "coordinates": [-117.5, 35.7, 8.1] } },
    { "type": "Feature", "id": "test0004",
      "properties": { "mag": null, "place": "TEST magnitude not yet computed", "time": 1793695000000, "type": "earthquake" },
      "geometry": { "type": "Point", "coordinates": [140.0, 36.0, 50.0] } },
    { "type": "Feature", "id": "test0005",
      "properties": { "mag": 3.4, "place": "TEST impossible latitude", "time": 1793695000000, "type": "earthquake" },
      "geometry": { "type": "Point", "coordinates": [10.0, 123.0, 5.0] } },
    { "type": "Feature", "id": "test0001",
      "properties": { "mag": 4.6, "place": "TEST duplicate id", "time": 1793696400000, "type": "earthquake" },
      "geometry": { "type": "Point", "coordinates": [92.02, 24.55, 35.2] } },
    { "type": "Feature", "id": "test0007",
      "properties": { "mag": 3.9, "place": "TEST quarry blast", "time": 1793694000000, "type": "quarry blast", "url": "javascript:alert(1)" },
      "geometry": { "type": "Point", "coordinates": [88.5, 23.1, 0.0] } }
  ]
}
```

### `src/lib/quakes.test.ts`

```ts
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
```

### `src/lib/quake-feed.test.ts`

```ts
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
```

### `src/app/api/quakes.test.ts`

```ts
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
```
