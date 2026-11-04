import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAfterRunnerForTests } from "@/lib/after-response";
import { resetAssessLimiter } from "@/lib/assessments";
import { assessmentState } from "@/lib/auto-assess";
import { closeDb, getDb } from "@/lib/db";
import { resetErrorCounts } from "@/lib/http";
import { POST } from "./report/route";

// S7 (SPEC §3): the citizen page now saves to the phone's queue and the sync loop sends it to POST /api/report. That route
// must schedule the same after-response assessment as /api/submit, while its answer stays the locked receipt, unchanged.

const ID = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f770001";
const report = { id: ID, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "building collapsed, people trapped under the rubble" };
const req = (body: unknown) => new Request("http://gateway.test/api/report", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const count = () => (getDb().prepare("select count(*) c from reports").get() as { c: number }).c;

let tasks: (() => Promise<unknown>)[] = [];
let restore: () => void;
const drain = async () => { while (tasks.length) { const t = tasks; tasks = []; await Promise.all(t.map((task) => task())); } };

beforeEach(() => {
  vi.stubEnv("AI_PROVIDER", "mock"); closeDb(); resetAssessLimiter(); resetErrorCounts();
  tasks = [];
  restore = setAfterRunnerForTests((task) => { tasks.push(task); });
});
afterEach(async () => { await drain(); restore(); closeDb(); vi.unstubAllEnvs(); });

describe("POST /api/report schedules the assessment (S7)", () => {
  it("answers with the receipt only, then the assessment runs after the response", async () => {
    const res = await POST(req(report));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ node: "gateway", id: ID, state: "received", received_at: expect.any(String) });
    expect(assessmentState(getDb(), ID).status).toBe("pending");
    await drain();
    expect(assessmentState(getDb(), ID).status).toBe("ok");
  });

  it("a retry of the same id is one report and the same receipt; an assessed report is not assessed again", async () => {
    const first = await (await POST(req(report))).text();
    await drain();
    const again = await (await POST(req(report))).text();
    expect(again).toBe(first);
    expect(count()).toBe(1);
    expect(tasks).toHaveLength(0);
  });

  it("a refused report schedules nothing", async () => {
    const res = await POST(req({ ...report, lat: "north" }));
    expect(res.status).toBe(400);
    expect(tasks).toHaveLength(0);
  });
});
