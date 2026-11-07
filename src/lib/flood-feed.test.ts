import { describe, expect, it, vi } from "vitest";
import { areaById } from "./areas";
import { createFloodFeed, RIVER_MIN_P50 } from "./flood-feed";

// S9a part 1 items 1-2: the gateway's copy of the Open-Meteo rain (GFS) and river (GloFAS) forecasts. Fetched on the
// server, at most once an hour (the river record once a day), the last good copy kept with its age, never throws.
// Invariant 11: no connection never means "no flood risk"; a river cell that does not carry the river is said so.

const OD = areaById("old-dhaka")!;
const SH = areaById("shyamoli")!;
const clock = (start = Date.parse("2026-07-01T10:20:00Z")) => {
  let t = start;
  return { now: () => new Date(t), advance: (ms: number) => { t += ms; } };
};
const rainBody = { hourly: { time: ["2026-07-01T10:00", "2026-07-01T11:00"], precipitation: [2, 3] } };
const meta = { last_run_initialisation_time: Date.parse("2026-07-01T06:00:00Z") / 1000 };
const riverBody = { daily: { time: ["2026-07-01", "2026-07-02"], river_discharge: [300, 410] } };
const history = (q: number) => ({ daily: { time: Array.from({ length: 100 }, (_, i) => `2020-01-${String((i % 28) + 1).padStart(2, "0")}`), river_discharge: Array.from({ length: 100 }, (_, i) => q + i) } });

function fakeFetch(opts: { fail?: RegExp; riverQ?: number } = {}) {
  return vi.fn(async (url: string) => {
    if (opts.fail?.test(url)) throw new TypeError("fetch failed");
    const j = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (url.includes("/data/ncep_gfs025/static/meta.json")) return j(meta);
    if (url.startsWith("https://api.open-meteo.com/v1/gfs?")) return j(rainBody);
    if (url.startsWith("https://flood-api.open-meteo.com/v1/flood?") && url.includes("start_date=2010-01-01")) return j(history(opts.riverQ ?? 100));
    if (url.startsWith("https://flood-api.open-meteo.com/v1/flood?")) return j(riverBody);
    return new Response("{}", { status: 404 });
  });
}
const calls = (f: ReturnType<typeof fakeFetch>, part: string) => f.mock.calls.filter(([u]) => String(u).includes(part)).length;

describe("rain (GFS via Open-Meteo)", () => {
  it("asks for the area centre's hourly rain, 4 days, in UTC; keeps when the run was made and when it was fetched", async () => {
    const f = fakeFetch();
    const r = await createFloodFeed({ fetchImpl: f, now: clock().now }).get(OD);
    const url = String(f.mock.calls.find(([u]) => String(u).includes("/v1/gfs?"))![0]);
    expect(url).toContain(`latitude=${OD.center.lat}`);
    expect(url).toContain(`longitude=${OD.center.lon}`);
    expect(url).toMatch(/hourly=precipitation.*forecast_days=4.*timezone=UTC/);
    expect(r.rain).toMatchObject({ made_at: "2026-07-01T06:00:00.000Z", fetched_at: "2026-07-01T10:20:00.000Z", stale: false });
    expect(r.rain!.hourly.mm).toEqual([2, 3]);
  });
  it("at most once an hour; after that it asks again", async () => {
    const f = fakeFetch(), c = clock();
    const feed = createFloodFeed({ fetchImpl: f, now: c.now });
    await feed.get(OD); c.advance(59 * 60_000); await feed.get(OD);
    expect(calls(f, "/v1/gfs?")).toBe(1);
    c.advance(2 * 60_000); await feed.get(OD);
    expect(calls(f, "/v1/gfs?")).toBe(2);
  });
  it("a failed fetch keeps the last copy, marked stale; with no copy at all there is no rain forecast (never 'dry')", async () => {
    const c = clock();
    let fail = false;
    const ok = fakeFetch();
    const f = vi.fn(async (u: string) => { if (fail) throw new TypeError("down"); return ok(u); });
    const feed = createFloodFeed({ fetchImpl: f, now: c.now });
    await feed.get(OD);
    fail = true; c.advance(61 * 60_000);
    const r = await feed.get(OD);
    expect(r.rain).toMatchObject({ stale: true, fetched_at: "2026-07-01T10:20:00.000Z" });
    expect((await createFloodFeed({ fetchImpl: fakeFetch({ fail: /./ }), now: clock().now }).get(OD)).rain).toBeNull();
  });
  it("the run time is optional: if the source does not say, it stays unknown", async () => {
    const r = await createFloodFeed({ fetchImpl: fakeFetch({ fail: /meta\.json/ }), now: clock().now }).get(OD);
    expect(r.rain).toMatchObject({ made_at: null, stale: false });
  });
});

describe("river (GloFAS via Open-Meteo)", () => {
  it("uses the area's river cell; the percentiles come from the record since 2010, asked for once a day", async () => {
    const f = fakeFetch({ riverQ: 300 }), c = clock();
    const feed = createFloodFeed({ fetchImpl: f, now: c.now });
    const r = await feed.get(OD);
    expect(r.river).toMatchObject({ usable: true, cell: { lat: 23.675, lon: 90.375 }, pct: { p50: 349, p75: 374, p90: 389 }, stale: false });
    if (!r.river.usable) throw new Error();
    expect(r.river.daily.q).toEqual([300, 410]);
    c.advance(2 * 3_600_000); await feed.get(OD);
    expect(calls(f, "start_date=2010-01-01")).toBe(1);
    expect(calls(f, "flood-api") - calls(f, "start_date=2010-01-01")).toBe(2);
  });
  it(`a cell whose median flow is under ${RIVER_MIN_P50} m³/s does not carry the river: not used, and said so`, async () => {
    const r = await createFloodFeed({ fetchImpl: fakeFetch({ riverQ: 0 }) /* median 49 */, now: clock().now }).get(OD);
    expect(r.river).toEqual({ usable: false, reason: "too_small", median: 49 });
  });
  it("an area with no river cell runs on rain only, and says why", async () => {
    const f = fakeFetch();
    const r = await createFloodFeed({ fetchImpl: f, now: clock().now }).get(SH);
    expect(r.river).toEqual({ usable: false, reason: "no_cell" });
    expect(calls(f, "flood-api")).toBe(0);
  });
  it("the river source down with no copy: not used, and said so", async () => {
    const r = await createFloodFeed({ fetchImpl: fakeFetch({ fail: /flood-api/ }), now: clock().now }).get(OD);
    expect(r.river).toEqual({ usable: false, reason: "unreachable" });
    expect(r.rain).not.toBeNull();
  });
});
