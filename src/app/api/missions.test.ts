import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser, login, resetLoginBackoff } from "@/lib/access";
import { closeDb, getDb } from "@/lib/db";
import { incidentOf } from "@/lib/incidents";
import { ensureTeam } from "@/lib/missions";
import { saveReport } from "@/lib/reports";
import { validateReport } from "@/lib/validate";
import { GET as viewIncident } from "./ops/incidents/[id]/route";
import { POST as requestRoute } from "./ops/incidents/[id]/missions/route";
import { GET as listRoute } from "./ops/missions/route";
import { POST as updateRoute } from "./ops/missions/[id]/updates/route";
import { GET as teamsRoute } from "./ops/teams/route";

// S6 over HTTP: the mission API is reached directly here, not through a page, to prove the server enforces every rule:
// no session → 401; foreign Origin → 403; a responder of another team → 403 even with the mission id; stale → 409.

const PW = "correct horse battery";
const ORIGIN = "http://localhost:3000";
const ORG = "Riverside Emergency Coordination (simulated)";
const KESTREL = "Rescue Unit Kestrel (simulated)";
const HERON = "Rescue Unit Heron (simulated)";
const RID = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760701";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const get = (cookie = "") => new Request(`${ORIGIN}/api/ops/x`, { headers: cookie ? { cookie } : {} });
const post = (cookie: string, body: unknown, origin = ORIGIN) => new Request(`${ORIGIN}/api/ops/x`, { method: "POST", headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const cookieFor = (username: string) => {
  const r = login(getDb(), { username, password: PW, ip: "t" });
  if (r.kind !== "ok") throw new Error(r.kind);
  return `qs_session=${r.token}`;
};
let coord = "", kestrel = "", heron = "", inc = "";

beforeEach(() => {
  closeDb();
  resetLoginBackoff();
  const db = getDb();
  ensureTeam(db, { name: KESTREL, organisation: ORG, capabilities: "search (simulated)" });
  ensureTeam(db, { name: HERON, organisation: ORG, capabilities: "first aid (simulated)" });
  createUser(db, { username: "coord.amina", password: PW, role: "coordinator", organisation: ORG, team: null });
  createUser(db, { username: "field.kestrel", password: PW, role: "field_responder", organisation: ORG, team: KESTREL });
  createUser(db, { username: "field.heron", password: PW, role: "field_responder", organisation: ORG, team: HERON });
  [coord, kestrel, heron] = ["coord.amina", "field.kestrel", "field.heron"].map(cookieFor);
  const v = validateReport({ id: RID, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-06T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "building fell, people trapped", people: "2-5", situation: "trapped", name: "Rahim Uddin" });
  if (!v.ok) throw new Error(v.reason);
  saveReport(db, v.report);
  inc = incidentOf(db, RID)!;
});
afterEach(() => closeDb());

const request = async (cookie = coord) => (await (await requestRoute(post(cookie, { team: KESTREL, brief: "Search the stairwell" }), ctx(inc))).json()).mission_id as string;
const step = (cookie: string, id: string, to: string, from: string, extra: object = {}) => updateRoute(post(cookie, { to, expected_from: from, ...extra }), ctx(id));

describe("mission API (S6)", () => {
  it("no session: 401 everywhere; foreign Origin: 403", async () => {
    expect((await teamsRoute(get())).status).toBe(401);
    expect((await listRoute(get())).status).toBe(401);
    expect((await requestRoute(post("", { team: KESTREL, brief: "x" }), ctx(inc))).status).toBe(401);
    expect((await requestRoute(post(coord, { team: KESTREL, brief: "x" }, "http://evil.example"), ctx(inc))).status).toBe(403);
    const id = await request();
    expect((await step("", id, "acknowledged", "requested")).status).toBe(401);
    expect((await step(kestrel, id, "acknowledged", "requested", {}) as Response).status).toBe(200);
    expect((await updateRoute(post(kestrel, { to: "en_route", expected_from: "acknowledged" }, "http://evil.example"), ctx(id))).status).toBe(403);
  });

  it("the full workflow over HTTP; another team is refused at every step and sees nothing", async () => {
    const id = await request();
    expect((await requestRoute(post(kestrel, { team: KESTREL, brief: "x" }), ctx(inc))).status).toBe(403);
    for (const [to, from] of [["acknowledged", "requested"], ["en_route", "acknowledged"], ["on_site", "en_route"]]) {
      expect((await step(heron, id, to, from)).status, `heron ${to}`).toBe(403);
      expect((await step(kestrel, id, to, from)).status, `kestrel ${to}`).toBe(200);
    }
    expect((await step(kestrel, id, "completion_reported", "on_site", { rescued: 2, note: "Two people out" })).status).toBe(200);
    expect((await step(kestrel, id, "completed", "completion_reported")).status).toBe(403);
    expect((await step(coord, id, "completed", "completion_reported")).status).toBe(200);
    expect((await (await listRoute(get(heron))).json()).missions).toEqual([]);
    const mine = (await (await listRoute(get(kestrel))).json()).missions;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id, status: "completed", simulated: true, team: KESTREL });
    expect(JSON.stringify(mine)).not.toMatch(/device_id|9d1e7a52|Rahim|blood_group/);
    const v = await (await viewIncident(get(coord), ctx(inc))).json();
    expect(v.incident.status).toBe("in_response"); // completing the mission did not resolve the incident
    expect(v.people.find((p: { condition: string }) => p.condition === "rescued").sources[0]).toMatchObject({ kind: "mission", min: 2, team: KESTREL });
    expect(v.missions[0].updates.map((u: { to_status: string }) => u.to_status)).toEqual(["requested", "acknowledged", "en_route", "on_site", "completion_reported", "completed"]);
  });

  it("stale 409, invalid step 409, bad input 400, unknown 404", async () => {
    const id = await request();
    expect((await step(kestrel, id, "acknowledged", "requested")).status).toBe(200);
    expect((await step(kestrel, id, "en_route", "requested")).status).toBe(409);
    expect((await step(kestrel, id, "completion_reported", "acknowledged", { rescued: 0 })).status).toBe(409);
    expect((await step(kestrel, id, "flying", "acknowledged")).status).toBe(400);
    expect((await step(kestrel, id, "en_route", "acknowledged", { rescued: "two" })).status).toBe(400);
    expect((await step(kestrel, id, "en_route", "acknowledged", { note: 5 })).status).toBe(400);
    expect((await updateRoute(post(kestrel, { to: "en_route" }), ctx(id))).status).toBe(400);
    expect((await step(kestrel, "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f769999", "en_route", "acknowledged")).status).toBe(404);
    expect((await step(kestrel, "nope", "en_route", "acknowledged")).status).toBe(400);
    expect((await requestRoute(post(coord, { team: "Nobody", brief: "x" }), ctx(inc))).status).toBe(404);
    expect((await requestRoute(post(coord, { team: KESTREL }), ctx(inc))).status).toBe(400);
  });

  it("abort needs a reason; teams list is coordinator-only and labelled simulated", async () => {
    const id = await request();
    expect((await step(coord, id, "aborted", "requested")).status).toBe(400);
    expect((await step(coord, id, "aborted", "requested", { note: "Duplicate request" })).status).toBe(200);
    expect((await teamsRoute(get(kestrel))).status).toBe(403);
    const teams = (await (await teamsRoute(get(coord))).json()).teams;
    expect(teams.map((t: { name: string; simulated: boolean }) => [t.name, t.simulated])).toEqual([[HERON, true], [KESTREL, true]]);
  });
});
