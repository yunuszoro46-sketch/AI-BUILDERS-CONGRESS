import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUser, login, resetLoginBackoff } from "@/lib/access";
import { closeDb, getDb } from "@/lib/db";
import { resetFloodFeedForTests } from "@/lib/flood-feed";
import { GET } from "./ops/flood/route";

// S9a part 1 over HTTP: GET /api/ops/flood?area=<id>&mode=live|replay, for a signed-in coordinator only.

const PW = "correct horse battery";
const ORG = "Riverside Emergency Coordination (simulated)";
let coord = "", field = "";
const cookieFor = (username: string) => {
  const r = login(getDb(), { username, password: PW, ip: "t" });
  if (r.kind !== "ok") throw new Error(r.kind);
  return `qs_session=${r.token}`;
};
const get = (q: string, cookie = coord) => GET(new Request(`http://localhost:3000/api/ops/flood${q}`, { headers: cookie ? { cookie } : {} }));

beforeEach(() => {
  closeDb();
  resetLoginBackoff();
  resetFloodFeedForTests();
  createUser(getDb(), { username: "coord.amina", password: PW, role: "coordinator", organisation: ORG, team: null });
  createUser(getDb(), { username: "field.kestrel", password: PW, role: "field_responder", organisation: ORG, team: "Rescue Unit Kestrel (simulated)" });
  [coord, field] = ["coord.amina", "field.kestrel"].map(cookieFor);
});
afterEach(() => vi.unstubAllGlobals());

describe("GET /api/ops/flood", () => {
  it("a coordinator gets the REPLAY for Old Dhaka, never cached", async () => {
    const res = await get("?area=old-dhaka&mode=replay");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
    const b = await res.json();
    expect(b).toMatchObject({ area: "old-dhaka", mode: "replay", label: { key: "fl_replay" }, version: "flood-rules-1" });
    expect(Object.keys(b.cells)).toHaveLength(96);
  });
  it("live, with Open-Meteo unreachable and no copy: 503 forecast_unavailable, not an empty map", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const res = await get("?area=old-dhaka&mode=live");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "forecast_unavailable" });
  });
  it("an area without a replay: 404 no_replay", async () => {
    const res = await get("?area=shyamoli&mode=replay");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "no_replay" });
  });
  it("F1.5: mode=observed gives the rain that fell for the saved replay", async () => {
    const res = await get("?area=feni&mode=observed");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ area: "feni", mode: "observed", label: { key: "fl_observed" } });
  });
  it("bad area or mode: 400", async () => {
    expect((await get("?area=mars&mode=live")).status).toBe(400);
    expect((await get("?area=old-dhaka&mode=tomorrow")).status).toBe(400);
  });
  it("only a coordinator: a field responder gets 403, no session 401", async () => {
    expect((await get("?area=old-dhaka&mode=replay", field)).status).toBe(403);
    expect((await get("?area=old-dhaka&mode=replay", "")).status).toBe(401);
  });
});
