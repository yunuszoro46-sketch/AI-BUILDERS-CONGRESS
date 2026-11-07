import { beforeEach, describe, expect, it } from "vitest";
import { createUser, login, resetLoginBackoff } from "@/lib/access";
import { closeDb, getDb } from "@/lib/db";
import { GET } from "./ops/surges/route";

// M-E over HTTP: GET /api/ops/surges?area=<id>, the unusual SOS surges in that area now. Signed-in coordinators only.

const PW = "correct horse battery";
const ORG = "Riverside Emergency Coordination (simulated)";
let coord = "", field = "";
const cookieFor = (username: string) => {
  const r = login(getDb(), { username, password: PW, ip: "t" });
  if (r.kind !== "ok") throw new Error(r.kind);
  return `qs_session=${r.token}`;
};
const get = (q: string, cookie = coord) => GET(new Request(`http://localhost:3000/api/ops/surges${q}`, { headers: cookie ? { cookie } : {} }));

beforeEach(() => {
  closeDb();
  resetLoginBackoff();
  createUser(getDb(), { username: "coord.amina", password: PW, role: "coordinator", organisation: ORG, team: null });
  createUser(getDb(), { username: "field.kestrel", password: PW, role: "field_responder", organisation: ORG, team: "Rescue Unit Kestrel (simulated)" });
  [coord, field] = ["coord.amina", "field.kestrel"].map(cookieFor);
});

describe("GET /api/ops/surges", () => {
  it("a coordinator gets the area's surges and the rule, never cached", async () => {
    const res = await get("?area=feni");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
    expect(await res.json()).toEqual({ area: "feni", rule: { windowMin: 10, baseMin: 60, minCount: 3, pMax: 0.01, floorPer10: 0.2 }, surges: [] });
  });
  it("bad area: 400; field responder 403; no session 401", async () => {
    expect((await get("?area=mars")).status).toBe(400);
    expect((await get("?area=feni", field)).status).toBe(403);
    expect((await get("?area=feni", "")).status).toBe(401);
  });
});
