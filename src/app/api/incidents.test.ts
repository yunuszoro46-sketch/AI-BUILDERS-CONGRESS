import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAfterRunnerForTests } from "@/lib/after-response";
import { resetAssessLimiter } from "@/lib/assessments";
import { closeDb } from "@/lib/db";
import { GET, OPTIONS, POST } from "./incidents/route";
import { POST as submit } from "./submit/route";

// GET /api/incidents: the responder feed for the browser demo. No PIN. Read only: it never calls a provider.

const ID = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760001";
const report = { id: ID, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "fire on the third floor", name: "Rahim" };

// AI-3b: the assessment runs after /api/submit answers. Here every scheduled task is held and awaited by settle().
let tasks: (() => Promise<unknown>)[] = [];
let restoreRunner = () => {};
const settle = async () => { while (tasks.length) { const t = tasks; tasks = []; await Promise.all(t.map((f) => f())); } };

beforeEach(() => { vi.stubEnv("AI_PROVIDER", "mock"); closeDb(); resetAssessLimiter(); tasks = []; restoreRunner = setAfterRunnerForTests((f) => { tasks.push(f); }); });
afterEach(async () => { await settle(); restoreRunner(); closeDb(); vi.unstubAllEnvs(); });

describe("GET /api/incidents", () => {
  it("is empty at first, with as_of, no-store and no PIN needed", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body.incidents).toEqual([]);
    expect(typeof body.as_of).toBe("string");
  });

  it("lists a submitted report with its assessment and leaks no device id or profile", async () => {
    await submit(new Request("http://gateway.test/api/submit", { method: "POST", body: JSON.stringify(report) }));
    await settle();
    const text = await (await GET()).text();
    const body = JSON.parse(text);
    expect(body.incidents).toHaveLength(1);
    expect(body.incidents[0]).toMatchObject({ id: ID, state: "received", assessment_status: "ok", assessment: { status: "ok" } });
    expect(text).not.toContain("device_id");
    expect(text).not.toContain("Rahim");
  });

  it("other methods answer 405", async () => {
    const res = await POST();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
    expect((await OPTIONS()).headers.get("allow")).toBe("GET, HEAD, OPTIONS");
  });
});
