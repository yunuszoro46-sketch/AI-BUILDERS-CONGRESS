import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser, login, resetLoginBackoff } from "@/lib/access";
import { closeDb, getDb } from "@/lib/db";
import { incidentOf } from "@/lib/incidents";
import { saveReport } from "@/lib/reports";
import { validateReport } from "@/lib/validate";
import { GET as list } from "./ops/incidents/route";
import { GET as view } from "./ops/incidents/[id]/route";
import { POST as linkRoute } from "./ops/incidents/[id]/link/route";
import { POST as peopleRoute } from "./ops/incidents/[id]/people/route";
import { POST as priorityRoute } from "./ops/incidents/[id]/priority/route";
import { POST as statusRoute } from "./ops/incidents/[id]/status/route";
import { POST as verifyRoute } from "./ops/incidents/[id]/verify/route";
import { POST as unlinkRoute } from "./ops/reports/[id]/unlink/route";
import { POST as decideRoute } from "./ops/suggestions/[id]/decision/route";

// S2: the coordinator's incident API. Signed-in session cookie required (401 otherwise); writes need an allowed Origin
// (403); the incidents module itself refuses anyone but a coordinator (403), so a field responder is refused too (N1).

const PW = "correct horse battery";
const ORIGIN = "http://localhost:3000";
const R = ["3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760301", "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760302"];
let coordCookie = "";
let fieldCookie = "";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const get = (cookie: string) => new Request(`${ORIGIN}/api/ops/x`, { headers: cookie ? { cookie } : {} });
const post = (cookie: string, body: unknown, origin = ORIGIN) => new Request(`${ORIGIN}/api/ops/x`, { method: "POST", headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const save = (id: string) => {
  const v = validateReport({ id, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-07T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "wall collapsed" });
  if (!v.ok) throw new Error(v.reason);
  saveReport(getDb(), v.report);
};
const cookieFor = (username: string) => {
  const r = login(getDb(), { username, password: PW, ip: "t" });
  if (r.kind !== "ok") throw new Error(r.kind);
  return `qs_session=${r.token}`;
};

beforeEach(() => {
  closeDb();
  resetLoginBackoff();
  createUser(getDb(), { username: "coord.amina", password: PW, role: "coordinator", organisation: "Riverside Emergency Coordination (simulated)", team: null });
  createUser(getDb(), { username: "field.kestrel", password: PW, role: "field_responder", organisation: "Riverside Emergency Coordination (simulated)", team: "Rescue Unit Kestrel (simulated)" });
  coordCookie = cookieFor("coord.amina");
  fieldCookie = cookieFor("field.kestrel");
  save(R[0]);
  save(R[1]);
});
afterEach(() => closeDb());

describe("/api/ops incidents", () => {
  it("no session: 401 on every route", async () => {
    const a = incidentOf(getDb(), R[0])!;
    expect((await list(get(""))).status).toBe(401);
    expect((await view(get(""), ctx(a))).status).toBe(401);
    expect((await linkRoute(post("", { report_id: R[1], expected_from: a }), ctx(a))).status).toBe(401);
    expect((await unlinkRoute(post("", { expected_incident: a }), ctx(R[0]))).status).toBe(401);
  });

  it("a field responder is refused by the module (403), on reads and writes", async () => {
    const a = incidentOf(getDb(), R[0])!;
    expect((await list(get(fieldCookie))).status).toBe(403);
    expect((await view(get(fieldCookie), ctx(a))).status).toBe(403);
    expect((await verifyRoute(post(fieldCookie, { what: "w", how: "h", expected_from: "open" }), ctx(a))).status).toBe(403);
  });

  it("writes from another origin are 403 even with a coordinator's cookie, and change nothing", async () => {
    const a = incidentOf(getDb(), R[0])!;
    const b = incidentOf(getDb(), R[1])!;
    const res = await linkRoute(post(coordCookie, { report_id: R[1], expected_from: b }, "http://evil.example"), ctx(a));
    expect(res.status).toBe(403);
    expect(incidentOf(getDb(), R[1])).toBe(b);
  });

  it("coordinator: list, view, link, unlink, verify, status, priority; the view shows names in the timeline", async () => {
    const a = incidentOf(getDb(), R[0])!;
    const b = incidentOf(getDb(), R[1])!;
    const l = await (await list(get(coordCookie))).json();
    expect(l.incidents).toHaveLength(2);
    expect((await linkRoute(post(coordCookie, { report_id: R[1], expected_from: b }), ctx(a))).status).toBe(200);
    const v = await (await view(get(coordCookie), ctx(a))).json();
    expect(v.reports.map((r: { id: string }) => r.id).sort()).toEqual([...R].sort());
    expect(v.timeline.some((e: { type: string; username: string }) => e.type === "report_linked_in" && e.username === "coord.amina")).toBe(true);
    expect(JSON.stringify(v)).not.toContain("device_id");
    const un = await unlinkRoute(post(coordCookie, { expected_incident: a }), ctx(R[1]));
    expect(un.status).toBe(200);
    expect((await un.json()).incident_id).toBe(incidentOf(getDb(), R[1]));
    expect((await verifyRoute(post(coordCookie, { what: "Collapse seen", how: "Call with a neighbour", expected_from: "open" }), ctx(a))).status).toBe(200);
    expect((await priorityRoute(post(coordCookie, { priority: "urgent" }), ctx(a))).status).toBe(200);
    expect((await statusRoute(post(coordCookie, { to: "dismissed", expected_from: "verified", note: "Duplicate" }), ctx(a))).status).toBe(200);
  });

  it("the coordinator views never carry device_id or the sensitive profile fields (name, blood group, age)", async () => {
    const id = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760309";
    const v = validateReport({ id, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-07T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "trapped", name: "Rahim Uddin", blood_group: "AB-", age: 47 });
    if (!v.ok) throw new Error(v.reason);
    saveReport(getDb(), v.report);
    const listText = await (await list(get(coordCookie))).text();
    const viewText = await (await view(get(coordCookie), ctx(incidentOf(getDb(), id)!))).text();
    for (const text of [listText, viewText]) {
      expect(text).not.toMatch(/device_id|9d1e7a52|Rahim|blood_group|AB-|"age"|"name"/);
    }
  });

  it("S4: a coordinator records a verified count; the view shows it beside the reports' counts; others are refused", async () => {
    const a = incidentOf(getDb(), R[0])!;
    expect((await peopleRoute(post("", { condition: "possibly_trapped", min: 2, max: 2 }), ctx(a))).status).toBe(401);
    expect((await peopleRoute(post(fieldCookie, { condition: "possibly_trapped", min: 2, max: 2 }), ctx(a))).status).toBe(403);
    expect((await peopleRoute(post(coordCookie, { condition: "possibly_trapped", min: 2, max: 2 }, "http://evil.example"), ctx(a))).status).toBe(403);
    expect((await peopleRoute(post(coordCookie, { condition: "possibly_trapped", min: "2" }), ctx(a))).status).toBe(400);
    expect((await peopleRoute(post(coordCookie, { condition: "possibly_trapped", min: 3, max: 1 }), ctx(a))).status).toBe(400);
    const ok = await peopleRoute(post(coordCookie, { condition: "possibly_trapped", min: 2, max: null, note: "Two seen at the window" }), ctx(a));
    expect(ok.status).toBe(200);
    const v = await (await view(get(coordCookie), ctx(a))).json();
    expect(v.people.map((p: { condition: string }) => p.condition)).toEqual(["possibly_trapped", "needs_help"]); // fixed order
    const trapped = v.people.find((p: { condition: string }) => p.condition === "possibly_trapped");
    expect(trapped.verified).toMatchObject({ min: 2, max: null, username: "coord.amina" });
    expect(v.incident.ai_suggested_priority).toBeNull(); // these reports have no assessment: no suggestion, never a guess
  });

  it("S4 route input: max is required (number or null), note must be text, unknown incident 404, merged incident 409", async () => {
    const a = incidentOf(getDb(), R[0])!;
    const b = incidentOf(getDb(), R[1])!;
    expect((await peopleRoute(post(coordCookie, { condition: "injured", min: 3 }), ctx(a))).status).toBe(400);
    expect((await peopleRoute(post(coordCookie, { condition: "injured", min: 3, max: "4" }), ctx(a))).status).toBe(400);
    expect((await peopleRoute(post(coordCookie, { condition: "injured", min: 3, max: 4, note: 5 }), ctx(a))).status).toBe(400);
    expect((await peopleRoute(post(coordCookie, { min: 3, max: 4 }), ctx(a))).status).toBe(400);
    expect((await peopleRoute(post(coordCookie, { condition: "injured", min: 1, max: 1 }), ctx("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f769999"))).status).toBe(404);
    await linkRoute(post(coordCookie, { report_id: R[1], expected_from: b }), ctx(a));
    expect((await peopleRoute(post(coordCookie, { condition: "injured", min: 1, max: 1 }), ctx(b))).status).toBe(409);
  });

  it("S5: deciding a suggestion: coordinator only, origin-checked, validated, once", async () => {
    getDb().prepare("insert into suggestions (kind, report_id, value, provider, model, prompt_version, created_at) values ('priority', ?, 'high', 'fake', 'f1', 'triage-v2', 't')").run(R[0]);
    const sid = (getDb().prepare("select id from suggestions").get() as { id: number }).id;
    const c = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
    expect((await decideRoute(post("", { decision: "accepted" }), c(sid))).status).toBe(401);
    expect((await decideRoute(post(fieldCookie, { decision: "accepted" }), c(sid))).status).toBe(403);
    expect((await decideRoute(post(coordCookie, { decision: "accepted" }, "http://evil.example"), c(sid))).status).toBe(403);
    expect((await decideRoute(post(coordCookie, { decision: "maybe" }), c(sid))).status).toBe(400);
    expect((await decideRoute(post(coordCookie, { decision: "accepted" }), c("abc"))).status).toBe(400);
    expect((await decideRoute(post(coordCookie, { decision: "accepted" }), c(999999))).status).toBe(404);
    expect((await decideRoute(post(coordCookie, { decision: "accepted", note: 5 }), c(sid))).status).toBe(400);
    expect((await decideRoute(post(coordCookie, { decision: "accepted" }), c(sid))).status).toBe(400); // must say what it saw
    expect((await decideRoute(post(coordCookie, { decision: "accepted", expected_priority: "low" }), c(sid))).status).toBe(409); // stale
    expect((await decideRoute(post(coordCookie, { decision: "accepted", expected_priority: null }), c(sid))).status).toBe(200);
    expect((await decideRoute(post(coordCookie, { decision: "rejected" }), c(sid))).status).toBe(409);
    const v = await (await view(get(coordCookie), ctx(incidentOf(getDb(), R[0])!))).json();
    expect(v.incident.priority).toBe("high");
    expect(v.suggestions[0]).toMatchObject({ decision: "accepted", decided_username: "coord.amina" });
  });

  it("409 on a stale expectation, 404 on an unknown incident, 400 on a bad body", async () => {
    const a = incidentOf(getDb(), R[0])!;
    expect((await linkRoute(post(coordCookie, { report_id: R[1], expected_from: a }), ctx(a))).status).toBe(409);
    expect((await view(get(coordCookie), ctx("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f769999"))).status).toBe(404);
    expect((await view(get(coordCookie), ctx("nope"))).status).toBe(400);
    expect((await verifyRoute(post(coordCookie, { what: "", how: "h", expected_from: "open" }), ctx(a))).status).toBe(400);
    expect((await linkRoute(post(coordCookie, { report_id: 5 }), ctx(a))).status).toBe(400);
  });
});
