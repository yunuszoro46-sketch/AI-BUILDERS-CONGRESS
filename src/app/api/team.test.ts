import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser, login, resetLoginBackoff } from "@/lib/access";
import { closeDb, getDb } from "@/lib/db";
import { incidentOf } from "@/lib/incidents";
import { ensureTeam } from "@/lib/missions";
import { saveReport } from "@/lib/reports";
import { validateReport } from "@/lib/validate";
import { POST as requestRoute } from "./ops/incidents/[id]/missions/route";
import { POST as updateRoute } from "./ops/missions/[id]/updates/route";
import { POST as positionRoute } from "./ops/missions/[id]/position/route";
import { GET as statusRoute } from "./status/[id]/route";
import { GET as signalGet, POST as signalRoute } from "./signal/[id]/route";

// S8b over HTTP: the citizen's status gains the team (only what the owner approved), the citizen can signal the team
// with the report id as the key, and only the team or a coordinator can share the team's position.

const PW = "correct horse battery";
const ORIGIN = "http://localhost:3000";
const ORG = "Riverside Emergency Coordination (simulated)";
const KESTREL = "Rescue Unit Kestrel (simulated)";
const HERON = "Rescue Unit Heron (simulated)";
const RID = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f790701";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (cookie: string, body: unknown, origin = ORIGIN) => new Request(`${ORIGIN}/api/x`, { method: "POST", headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const cookieFor = (username: string) => {
  const r = login(getDb(), { username, password: PW, ip: "t" });
  if (r.kind !== "ok") throw new Error(r.kind);
  return `qs_session=${r.token}`;
};
let coord = "", kestrel = "", heron = "", mission = "";

beforeEach(async () => {
  closeDb();
  resetLoginBackoff();
  const db = getDb();
  ensureTeam(db, { name: KESTREL, organisation: ORG, capabilities: "search (simulated)", base: { lat: 23.72162, lon: 90.39032, label: "Lalbagh Fire Station" } });
  ensureTeam(db, { name: HERON, organisation: ORG, capabilities: "first aid (simulated)" });
  createUser(db, { username: "coord.amina", password: PW, role: "coordinator", organisation: ORG, team: null });
  createUser(db, { username: "field.kestrel", password: PW, role: "field_responder", organisation: ORG, team: KESTREL });
  createUser(db, { username: "field.heron", password: PW, role: "field_responder", organisation: ORG, team: HERON });
  [coord, kestrel, heron] = ["coord.amina", "field.kestrel", "field.heron"].map(cookieFor);
  const v = validateReport({ id: RID, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-07T10:00:00Z", lat: 23.7118, lon: 90.4048, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "wall fell, two people trapped", situation: "trapped" });
  if (!v.ok) throw new Error(v.reason);
  saveReport(db, v.report);
  mission = (await (await requestRoute(post(coord, { team: KESTREL, brief: "Search" }), ctx(incidentOf(db, RID)!))).json()).mission_id;
});
afterEach(() => closeDb());

const step = (cookie: string, to: string, from: string) => updateRoute(post(cookie, { to, expected_from: from }), ctx(mission));
const status = async () => (await statusRoute(new Request(`${ORIGIN}/api/status/${RID}`), ctx(RID))).json();

describe("GET /api/status/:id gains the team (owner-approved contract change, S8b)", () => {
  it("mission is null until the team is on its way, then only the approved fields", async () => {
    expect((await status()).mission).toBeNull();
    await step(kestrel, "acknowledged", "requested");
    expect((await status()).mission).toBeNull();
    await step(kestrel, "en_route", "acknowledged");
    const m = (await status()).mission;
    expect(Object.keys(m).sort()).toEqual(["distance_kind", "distance_m", "eta_min", "simulated", "state", "team", "team_position", "updated_at"]);
    expect(m).toMatchObject({ team: "Rescue Unit Kestrel", simulated: true, state: "en_route", distance_kind: "straight_line", team_position: { source: "base" } });
    const body = JSON.stringify(await status());
    expect(body).not.toMatch(/device|brief|username|organisation|note|people/);
  });
});

describe("POST /api/signal/:id (the report id is the key)", () => {
  const signal = (id = RID) => signalRoute(new Request(`${ORIGIN}/api/signal/${id}`, { method: "POST" }), ctx(id));
  it("409 before the team is on its way; 200 while en route; repeats inside a few seconds are not stored again", async () => {
    expect((await signal()).status).toBe(409);
    await step(kestrel, "acknowledged", "requested");
    await step(kestrel, "en_route", "acknowledged");
    const first = await signal();
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ stored: true });
    expect(await (await signal()).json()).toMatchObject({ stored: false });
  });
  it("an unknown report is 404, a malformed id 400, and GET is 405", async () => {
    expect((await signal("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f799999")).status).toBe(404);
    expect((await signal("nope")).status).toBe(400);
    expect((await signalGet()).status).toBe(405);
  });
});

describe("POST /api/ops/missions/:id/position", () => {
  const share = (cookie: string, body: object = { lat: 23.715, lon: 90.40, source: "gps" }) => positionRoute(post(cookie, body), ctx(mission));
  it("no session 401; another team 403; the team 200 while en route; not en route 409; bad input 400", async () => {
    expect((await share("")).status).toBe(401);
    expect((await share(kestrel)).status).toBe(409);
    await step(kestrel, "acknowledged", "requested");
    await step(kestrel, "en_route", "acknowledged");
    expect((await share(heron)).status).toBe(403);
    expect((await share(kestrel)).status).toBe(200);
    expect((await share(coord, { lat: 23.714, lon: 90.401, source: "simulated" })).status).toBe(200);
    expect((await share(kestrel, { lat: "x", lon: 90.4, source: "gps" })).status).toBe(400);
    expect((await share(kestrel, { lat: 23.7, lon: 90.4, source: "radio" })).status).toBe(400);
    expect((await status()).mission.team_position).toMatchObject({ lat: 23.714, lon: 90.401, source: "simulated" });
  });
  it("a foreign Origin is refused", async () => {
    await step(kestrel, "acknowledged", "requested");
    await step(kestrel, "en_route", "acknowledged");
    expect((await positionRoute(post(kestrel, { lat: 23.7, lon: 90.4, source: "gps" }, "http://evil.example"), ctx(mission))).status).toBe(403);
  });
});
