import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import * as hazardsRoute from "./hazards/route";
import * as reportRoute from "./report/route";
import * as reportsRoute from "./reports/route";
import * as statusRoute from "./status/[id]/route";
import * as verifyRoute from "./verify/[id]/route";

// Batch 1 of the T01-T03 audit fixes: F-3, F-4, F-6, F-13 and the device_id removal.
// Expected behaviour comes from plan section 4, "Gateway API contract" and "Operations".

const ID1 = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a01";
const GOOD_PIN = "audit-pin-12345";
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

beforeEach(() => {
  vi.stubEnv("VERIFIER_PIN", GOOD_PIN);
  closeDb();
});
afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("F-3: every /api route is nodejs and force-dynamic", () => {
  const routes = {
    "/api/report": reportRoute,
    "/api/reports": reportsRoute,
    "/api/hazards": hazardsRoute,
    "/api/status/[id]": statusRoute,
    "/api/verify/[id]": verifyRoute,
  };
  it.each(Object.entries(routes))("%s", (_path, mod) => {
    expect((mod as { runtime?: string }).runtime).toBe("nodejs");
    expect((mod as { dynamic?: string }).dynamic).toBe("force-dynamic");
  });
  it("covers all five routes", () => expect(Object.keys(routes)).toHaveLength(5));
});

describe("F-4: a weak VERIFIER_PIN is treated as unset (401 on every PIN route)", () => {
  async function seed() {
    vi.stubEnv("VERIFIER_PIN", GOOD_PIN);
    await reportRoute.POST(send("POST", "/api/report", SOS));
  }
  const status = async () => (getDb().prepare("select state from reports where id = ?").get(ID1) as { state: string }).state;

  it.each([
    ["empty", ""],
    ["the placeholder change-me", "change-me"],
    ["7 characters", "abcd123"],
    ["1 character", "x"],
  ])("%s: the matching header is still refused", async (_name, pin) => {
    await seed();
    vi.stubEnv("VERIFIER_PIN", pin);
    const header = { "x-verifier-pin": pin };
    expect((await reportsRoute.GET(send("GET", "/api/reports", undefined, header))).status).toBe(401);
    expect((await verifyRoute.POST(send("POST", `/api/verify/${ID1}`, { state: "acknowledged" }, header), ctx(ID1))).status).toBe(401);
    expect(await status()).toBe("received");
  });

  it("8 characters that are not the placeholder work", async () => {
    await seed();
    vi.stubEnv("VERIFIER_PIN", "abcd1234");
    const header = { "x-verifier-pin": "abcd1234" };
    expect((await reportsRoute.GET(send("GET", "/api/reports", undefined, header))).status).toBe(200);
    expect((await verifyRoute.POST(send("POST", `/api/verify/${ID1}`, { state: "acknowledged" }, header), ctx(ID1))).status).toBe(200);
  });
});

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

  it("POST /api/verify/:id: 400, stopped early, state unchanged", async () => {
    await reportRoute.POST(send("POST", "/api/report", SOS));
    const { stream, state } = endlessBody(8 * 1024 * 1024);
    const res = await verifyRoute.POST(streamed(`/api/verify/${ID1}`, stream, { "x-verifier-pin": GOOD_PIN }), ctx(ID1));
    expect(res.status).toBe(400);
    expect(state.pulled).toBeLessThan(128 * 1024);
    expect(state.cancelled).toBe(true);
    expect((getDb().prepare("select state from reports where id = ?").get(ID1) as { state: string }).state).toBe("received");
  });
});

describe("F-13: a 503 logs only the route and an error code", () => {
  it("never logs the body, notes, coordinates, PIN or file path", async () => {
    vi.stubEnv("DB_PATH", "/nonexistent-dir/for/quakeshield/gateway.db");
    closeDb();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await reportRoute.POST(send("POST", "/api/report", { ...SOS, note: "SECRET-NOTE-TEXT", lat: 23.123456, lon: 90.654321 }, { "x-verifier-pin": GOOD_PIN }));
    expect(res.status).toBe(503);
    expect(err).toHaveBeenCalledTimes(1);
    const logged = err.mock.calls.map((c) => c.map(String).join(" ")).join("\n") + out.mock.calls.map((c) => c.map(String).join(" ")).join("\n");
    expect(logged).toBe("[quakeshield] /api/report 503 QS_DB_OPEN");
    for (const secret of ["SECRET-NOTE-TEXT", "23.123456", "90.654321", GOOD_PIN, "nonexistent-dir", ID1]) {
      expect(logged).not.toContain(secret);
    }
  });

  it.each([
    ["GET", "/api/hazards", () => hazardsRoute.GET(), "/api/hazards"],
    ["GET", `/api/status/${ID1}`, () => statusRoute.GET(send("GET", `/api/status/${ID1}`), ctx(ID1)), "/api/status/:id"],
    ["GET", "/api/reports", () => reportsRoute.GET(send("GET", "/api/reports", undefined, { "x-verifier-pin": GOOD_PIN })), "/api/reports"],
    ["POST", `/api/verify/${ID1}`, () => verifyRoute.POST(send("POST", `/api/verify/${ID1}`, { state: "acknowledged" }, { "x-verifier-pin": GOOD_PIN }), ctx(ID1)), "/api/verify/:id"],
  ])("%s %s logs its own route name", async (_m, _p, call, route) => {
    vi.stubEnv("DB_PATH", "/nonexistent-dir/for/quakeshield/gateway.db");
    closeDb();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call();
    expect(res.status).toBe(503);
    expect(err.mock.calls[0].map(String).join(" ")).toBe(`[quakeshield] ${route} 503 QS_DB_OPEN`);
  });
});

describe("GET /api/reports does not return device_id", () => {
  it("no row has a device_id key, but the rest is still there", async () => {
    await reportRoute.POST(send("POST", "/api/report", SOS));
    const body = await (await reportsRoute.GET(send("GET", "/api/reports", undefined, { "x-verifier-pin": GOOD_PIN }))).json();
    expect(body.reports).toHaveLength(1);
    expect(Object.keys(body.reports[0])).not.toContain("device_id");
    expect(body.reports[0]).toMatchObject({ id: ID1, kind: "sos", lat: 23.7465, lon: 90.376, state: "received" });
  });
});
