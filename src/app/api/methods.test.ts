import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb } from "@/lib/db";
import * as hazards from "./ops/hazards/route";
import * as verify from "./ops/reports/[id]/verify/route";
import * as report from "./report/route";
import * as status from "./status/[id]/route";
import * as submit from "./submit/route";

// F-14: a method a route does not support answers 405 with Allow and Cache-Control: no-store.
// S3: /api/verify/:id and /api/hazards moved to /api/ops/reports/:id/verify and /api/ops/hazards; /api/reports was
// retired with the PIN (no replacement route), so it is no longer listed.

type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response> | Response;
const ID = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a01";
const ctx = { params: Promise.resolve({ id: ID }) };

const POST_ONLY = "POST, OPTIONS";
const GET_ONLY = "GET, HEAD, OPTIONS";
const routes: [string, Record<string, unknown>, string, string[]][] = [
  ["/api/report", report, POST_ONLY, ["GET", "HEAD", "PUT", "PATCH", "DELETE"]],
  ["/api/submit", submit, POST_ONLY, ["GET", "HEAD", "PUT", "PATCH", "DELETE"]],
  [`/api/ops/reports/${ID}/verify`, verify, POST_ONLY, ["GET", "HEAD", "PUT", "PATCH", "DELETE"]],
  ["/api/ops/hazards", hazards, GET_ONLY, ["POST", "PUT", "PATCH", "DELETE"]],
  [`/api/status/${ID}`, status, GET_ONLY, ["POST", "PUT", "PATCH", "DELETE"]],
];

beforeEach(() => {
  // A broken database path and no session: a 405 must not need either.
  vi.stubEnv("DB_PATH", "/nonexistent-dir/for/quakeshield/gateway.db");
  closeDb();
});
afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe.each(routes)("%s", (path, mod, allow, unsupported) => {
  it.each(unsupported)("%s answers 405 with Allow and no-store, without touching the database or the session", async (method) => {
    const handler = mod[method] as Handler | undefined;
    expect(handler, `${path} does not export ${method}`).toBeTypeOf("function");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await handler!(new Request("http://gateway.test" + path, { method }), ctx);
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe(allow);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type")).toContain("application/json");
    if (method !== "HEAD") expect(await res.json()).toEqual({ error: "method_not_allowed" });
    expect(err).not.toHaveBeenCalled(); // never reached the broken database
  });
});

// Found by probing the built server: once every method has a handler, Next.js's automatic OPTIONS
// answer lists all of them as allowed. Each route must answer OPTIONS itself, with the truth.
describe.each(routes)("%s OPTIONS", (path, mod, allow) => {
  it("answers 204 with only the methods it supports, no-store, and no body", async () => {
    const handler = mod.OPTIONS as Handler | undefined;
    expect(handler, `${path} does not export OPTIONS`).toBeTypeOf("function");
    const res = await handler!(new Request("http://gateway.test" + path, { method: "OPTIONS" }), ctx);
    expect(res.status).toBe(204);
    expect(res.headers.get("allow")).toBe(allow);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe("");
  });
});
