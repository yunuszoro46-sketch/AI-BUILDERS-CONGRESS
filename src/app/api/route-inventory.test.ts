import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAfterRunnerForTests } from "@/lib/after-response";
import { resetAssessLimiter } from "@/lib/assessments";
import { assessmentState } from "@/lib/auto-assess";
import { closeDb, getDb } from "@/lib/db";

// S3 / N3: the whole public surface of /api, checked from the outside. Every route that exists is listed here with who
// may call it. A citizen (or anyone without a session) can reach only the citizen routes, and their answers carry only
// allow-listed fields: never another report's id, a coordinate, a note or AI output. A report UUID is a bearer
// capability: knowing one gives that report's status and nothing else.

const API = path.join(import.meta.dirname);
const routes = (dir = API, base = "/api"): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (!e.isDirectory() || e.name.startsWith("__")) return [];
    const sub = path.join(dir, e.name);
    const here = fs.existsSync(path.join(sub, "route.ts")) ? [`${base}/${e.name}`] : [];
    return [...here, ...routes(sub, `${base}/${e.name}`)];
  });

const PUBLIC = ["/api/health", "/api/ready", "/api/quakes", "/api/report", "/api/submit", "/api/status/[id]", "/api/signal/[id]", "/api/session"]; // signal: S8b, owner-approved

describe("route inventory", () => {
  it("every route is either a listed public route or under /api/ops (signed in)", () => {
    const all = routes().sort();
    const unexpected = all.filter((r) => !PUBLIC.includes(r) && !r.startsWith("/api/ops/"));
    expect(unexpected).toEqual([]);
  });

  it("the retired routes are gone: PIN routes, the public incident feed, public hazards, manual assess", () => {
    const all = routes();
    for (const gone of ["/api/reports", "/api/verify/[id]", "/api/alert/[id]", "/api/assess/[id]", "/api/incidents", "/api/incidents/[id]", "/api/hazards"]) {
      expect(all, gone).not.toContain(gone);
    }
    expect(fs.existsSync(path.join(API, "../../lib/auth.ts"))).toBe(false);
  });

  it("every /api/ops route refuses a caller without a session: 401 (or 405 for a method it does not have), never data", async () => {
    const id = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760901";
    for (const r of routes().filter((x) => x.startsWith("/api/ops/"))) {
      const mod = await import(`.${r.slice(4)}/route`);
      let saw401 = false;
      for (const method of ["GET", "POST"] as const) {
        if (typeof mod[method] !== "function") continue;
        const req = new Request(`http://localhost:3000${r.replaceAll("[id]", id)}`, { method, headers: { origin: "http://localhost:3000", "content-type": "application/json" }, ...(method === "POST" ? { body: "{}" } : {}) });
        const res: Response = await mod[method](req, { params: Promise.resolve({ id }) });
        expect([401, 405], `${method} ${r}`).toContain(res.status);
        if (res.status === 401) saw401 = true;
      }
      expect(saw401, r).toBe(true);
    }
  });
});

// ---- what a citizen's answers may contain ----------------------------------------------------------------------

const A = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760911";
const B = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760912";
const body = (id: string, note: string) => ({ id, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-10T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note });
let tasks: (() => Promise<unknown>)[] = [];
let restore = () => {};
const drain = async () => { while (tasks.length) { const t = tasks; tasks = []; await Promise.all(t.map((f) => f())); } };

beforeEach(() => { vi.stubEnv("AI_PROVIDER", "mock"); closeDb(); resetAssessLimiter(); tasks = []; restore = setAfterRunnerForTests((f) => { tasks.push(f); }); });
afterEach(async () => { await drain(); restore(); closeDb(); vi.unstubAllEnvs(); });

describe("citizen answers (N3)", () => {
  it("submit and status never carry another report's id, a coordinate, a note or AI output", async () => {
    const { POST: submit } = await import("./submit/route");
    const { GET: status } = await import("./status/[id]/route");
    const send = (id: string, note: string) => submit(new Request("http://localhost:3000/api/submit", { method: "POST", body: JSON.stringify(body(id, note)) }));
    await send(B, "building collapsed, people trapped");
    await drain();
    await send(A, "building collapsed next door, people trapped");
    await drain();
    // Precondition: A's stored assessment really names B as possibly related (coordinator-only information). Without
    // this the leak check below could pass without testing anything.
    const stA = assessmentState(getDb(), A);
    expect(stA.status).toBe("ok");
    if (stA.status === "ok") expect(stA.stored.assessment.possible_related_report_ids).toContain(B);
    const texts = [await (await send(A, "again")).text(), await (await status(new Request("http://x"), { params: Promise.resolve({ id: A }) })).text()];
    for (const text of texts) {
      expect(text).not.toContain(B);
      expect(text).not.toMatch(/23\.76|90\.36|lat|lon|note|trapped|evidence|priority|incident_type|confidence|people|condition|ai_suggested/);
    }
    const sub = JSON.parse(texts[0]);
    expect(Object.keys(sub).sort()).toEqual(["assessment_status", "receipt"]);
    expect(sub.assessment_status).toBe("ok");
    const st = JSON.parse(texts[1]);
    expect(Object.keys(st).sort()).toEqual(["assessment_status", "id", "kind", "locate_requested_at", "mission", "node", "received_at", "server_time", "state"]);
    expect(st.mission).toBeNull(); // S8b: only the team on its way to this report, when there is one (team.test.ts)
  });

  it("POST /api/report answers the receipt only: the citizen's own id, nothing about any other report", async () => {
    const { POST: submit } = await import("./submit/route");
    const { POST: report } = await import("./report/route");
    await submit(new Request("http://localhost:3000/api/submit", { method: "POST", body: JSON.stringify(body(B, "building collapsed, people trapped")) }));
    await drain();
    const text = await (await report(new Request("http://localhost:3000/api/report", { method: "POST", body: JSON.stringify(body(A, "building collapsed next door")) }))).text();
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["id", "node", "received_at", "state"]);
    expect(text).not.toContain(B);
    expect(text).not.toMatch(/23\.76|90\.36|note|collapsed/);
  });

  it("a new report's first answer says pending", async () => {
    const { POST: submit } = await import("./submit/route");
    const res = await submit(new Request("http://localhost:3000/api/submit", { method: "POST", body: JSON.stringify(body(A, "fire on the stairs")) }));
    expect(await res.json()).toMatchObject({ assessment_status: "pending" });
  });
});
