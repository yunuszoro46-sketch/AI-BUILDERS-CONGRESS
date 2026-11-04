import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { signedIn } from "./__helpers__/session";
import * as hazardsRoute from "./ops/hazards/route";
import * as verifyRoute from "./ops/reports/[id]/verify/route";
import * as reportRoute from "./report/route";
import * as statusRoute from "./status/[id]/route";
import * as submitRoute from "./submit/route";

// Batch 1 of the T01-T03 audit fixes: F-3, F-4, F-6, F-13 and the device_id removal.
// Expected behaviour comes from plan section 4, "Gateway API contract" and "Operations".
// S3: verify and hazards are the /api/ops routes with a coordinator session; the verifier PIN and /api/reports are retired.

const ID1 = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a01";
const SOS = {
  id: ID1,
  kind: "sos",
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10",
  created_at: "2026-11-02T10:00:00Z",
  lat: 23.7465,
  lon: 90.376,
  accuracy_m: 12,
  location_source: "gnss",
  lang: "bn",
  app_version: "0.1.0",
};
const BASE = "http://gateway.test";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(BASE + path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });

let coordinator: Record<string, string>;
beforeEach(() => {
  closeDb();
  coordinator = signedIn();
});
afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("F-3: every /api route is nodejs and force-dynamic", () => {
  const routes = {
    "/api/report": reportRoute,
    "/api/submit": submitRoute,
    "/api/ops/hazards": hazardsRoute,
    "/api/status/[id]": statusRoute,
    "/api/ops/reports/[id]/verify": verifyRoute,
  };
  it.each(Object.entries(routes))("%s", (_path, mod) => {
    expect((mod as { runtime?: string }).runtime).toBe("nodejs");
    expect((mod as { dynamic?: string }).dynamic).toBe("force-dynamic");
  });
  it("covers all five routes", () => expect(Object.keys(routes)).toHaveLength(5));
});

// S3: "F-4: a weak VERIFIER_PIN is treated as unset" was retired with the PIN; session auth is tested in session.test.ts,
// ops.test.ts and access.test.ts.

describe("F-6: the 16 KB cap holds on report and verify even with no Content-Length", () => {
  function endlessBody(total: number) {
    const state = { pulled: 0, cancelled: false };
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent >= total) return c.close();
        const n = Math.min(4096, total - sent);
        sent += n;
        state.pulled += n;
        c.enqueue(new Uint8Array(n).fill(97));
      },
      cancel() {
        state.cancelled = true;
      },
    });
    return { stream, state };
  }
  const streamed = (path: string, stream: ReadableStream, headers: Record<string, string> = {}) =>
    new Request(BASE + path, { method: "POST", body: stream, duplex: "half", headers: { "content-type": "application/json", ...headers } } as RequestInit);

  it("POST /api/report: 400, stopped early, nothing stored", async () => {
    const { stream, state } = endlessBody(8 * 1024 * 1024);
    const res = await reportRoute.POST(streamed("/api/report", stream));
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toContain("16 KB");
    expect(state.pulled).toBeLessThan(128 * 1024);
    expect(state.cancelled).toBe(true);
    expect((getDb().prepare("select count(*) as c from reports").get() as { c: number }).c).toBe(0);
  });

  it("POST /api/ops/reports/:id/verify: 400, stopped early, state unchanged", async () => {
    await reportRoute.POST(send("POST", "/api/report", SOS));
    const { stream, state } = endlessBody(8 * 1024 * 1024);
    const res = await verifyRoute.POST(streamed(`/api/ops/reports/${ID1}/verify`, stream, coordinator), ctx(ID1));
    expect(res.status).toBe(400);
    expect(state.pulled).toBeLessThan(128 * 1024);
    expect(state.cancelled).toBe(true);
    expect((getDb().prepare("select state from reports where id = ?").get(ID1) as { state: string }).state).toBe("received");
  });
});

describe("F-13: a 503 logs only the route and an error code", () => {
  it("never logs the body, notes, coordinates, session token or file path", async () => {
    vi.stubEnv("DB_PATH", "/nonexistent-dir/for/quakeshield/gateway.db");
    closeDb();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await reportRoute.POST(send("POST", "/api/report", { ...SOS, note: "SECRET-NOTE-TEXT", lat: 23.123456, lon: 90.654321 }, coordinator));
    expect(res.status).toBe(503);
    expect(err).toHaveBeenCalledTimes(1);
    const logged = err.mock.calls.map((c) => c.map(String).join(" ")).join("\n") + out.mock.calls.map((c) => c.map(String).join(" ")).join("\n");
    expect(logged).toBe("[quakeshield] /api/report 503 QS_DB_OPEN");
    for (const secret of ["SECRET-NOTE-TEXT", "23.123456", "90.654321", coordinator.cookie.split("=")[1], "nonexistent-dir", ID1]) {
      expect(logged).not.toContain(secret);
    }
  });

  it.each([
    ["GET", "/api/ops/hazards", () => hazardsRoute.GET(send("GET", "/api/ops/hazards", undefined, coordinator)), "/api/ops/hazards"],
    ["GET", `/api/status/${ID1}`, () => statusRoute.GET(send("GET", `/api/status/${ID1}`), ctx(ID1)), "/api/status/:id"],
    ["POST", `/api/ops/reports/${ID1}/verify`, () => verifyRoute.POST(send("POST", `/api/ops/reports/${ID1}/verify`, { state: "acknowledged" }, coordinator), ctx(ID1)), "/api/ops/reports/:id/verify"],
  ])("%s %s logs its own route name", async (_m, _p, call, route) => {
    vi.stubEnv("DB_PATH", "/nonexistent-dir/for/quakeshield/gateway.db");
    closeDb();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call();
    expect(res.status).toBe(503);
    expect(err.mock.calls[0].map(String).join(" ")).toBe(`[quakeshield] ${route} 503 QS_DB_OPEN`);
  });
});

// S3: "GET /api/reports does not return device_id" was retired with /api/reports (no replacement route). The citizen
// surface is checked for leaks in route-inventory.test.ts.
