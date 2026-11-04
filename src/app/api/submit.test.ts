import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAfterRunnerForTests } from "@/lib/after-response";
import { resetAssessLimiter } from "@/lib/assessments";
import { assessmentState } from "@/lib/auto-assess";
import { closeDb, getDb } from "@/lib/db";
import { resetErrorCounts } from "@/lib/http";
import { GET as getStatus } from "./status/[id]/route";
import { GET, OPTIONS, POST } from "./submit/route";

// POST /api/submit: the browser demo's single entry. Saves the report with the same logic as /api/report and answers at
// once with the receipt and assessment "pending"; the assessment runs on the server AFTER the response (AI-3b, via
// next/server after(), replaced here by a runner the test controls). No sign-in. A failed or missing assessment never
// undoes or blocks the save (invariant 3).
// S3: the answer is {receipt, assessment_status} only (N3). The citizen reads the status through GET /api/status/:id;
// the stored assessment itself is coordinator information, so its content is read here from the database
// (assessmentState). GET /api/incidents/:id was retired.

const ID = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760001";
const report = { id: ID, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "building collapsed, people trapped under the rubble" };
const req = (body: unknown, raw = false) => new Request("http://gateway.test/api/submit", { method: "POST", body: raw ? (body as string) : JSON.stringify(body), headers: { "content-type": "application/json" } });
const count = (table: string) => (getDb().prepare(`select count(*) c from ${table}`).get() as { c: number }).c;

let tasks: (() => Promise<unknown>)[] = [];
let restoreRunner: () => void;
// Runs every scheduled after-response task to completion, as the server does once the response is sent.
const drain = async () => { while (tasks.length) { const t = tasks; tasks = []; await Promise.all(t.map((task) => task())); } };
const status = (id = ID) => getStatus(new Request(`http://gateway.test/api/status/${id}`), { params: Promise.resolve({ id }) });
const statusOf = async (id = ID) => (await (await status(id)).json()).assessment_status;
const stored = (id = ID) => assessmentState(getDb(), id);

beforeEach(() => {
  vi.stubEnv("AI_PROVIDER", "mock"); closeDb(); resetAssessLimiter(); resetErrorCounts();
  tasks = [];
  restoreRunner = setAfterRunnerForTests((task) => { tasks.push(task); }); // held until drain(), like after()
});
afterEach(async () => { await drain(); restoreRunner(); closeDb(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("POST /api/submit", () => {
  it("a client cannot supply or overwrite an assessment: extra fields never reach the stored assessment", async () => {
    const forged = { ...report, assessment: { incident_type: "fire", priority: "low", confidence: 1, evidence: ["forged"] }, possible_related_report_ids: ["3f2b1c9e-5a7d-4e61-9b0a-2c8d4f769999"], priority: "low", status: "ok" };
    const res = await POST(req(forged));
    if (res.status === 200) {
      await drain();
      const st = assessmentState(getDb(), ID);
      expect(st.status).toBe("ok");
      if (st.status === "ok") {
        expect(st.stored.provider).toBe("mock");
        expect(st.stored.assessment.evidence).not.toContain("forged");
        expect(st.stored.assessment.possible_related_report_ids).not.toContain("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f769999");
      }
    } else {
      expect(res.status).toBe(400); // or the validator refuses unknown fields outright
    }
    expect(JSON.stringify(getDb().prepare("select * from reports").all())).not.toContain("forged");
  });


  it("needs no sign-in: saves, answers with the receipt and assessment_status pending, BEFORE any provider call", async () => {
    const res = await POST(req(report));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(Object.keys(body)).toEqual(["receipt", "assessment_status"]);
    expect(body.receipt).toMatchObject({ node: "gateway", id: ID, state: "received" });
    expect(body.assessment_status).toBe("pending");
    expect(count("reports")).toBe(1);
    expect(count("assessments")).toBe(0); // nothing ran before the response
    expect(tasks).toHaveLength(1);
  });

  it("after the response the scheduled task stores the mock assessment; GET /api/status/:id says pending, then ok", async () => {
    await POST(req(report));
    expect(await statusOf()).toBe("pending");
    expect(stored().status).toBe("pending");
    await drain();
    expect(count("assessments")).toBe(1);
    expect(await statusOf()).toBe("ok");
    const st = stored();
    expect(st.status).toBe("ok");
    if (st.status !== "ok") return;
    expect(st.stored).toMatchObject({ report_id: ID, report_version: 1, status: "ok", provider: "mock" });
    expect(st.stored.assessment.requires_human_review).toBe(true);
    expect(st.stored.assessment.evidence.length).toBeGreaterThan(0);
  });

  it("the submit answer and GET /api/status/:id (404 unknown, 400 malformed) carry no device id, profile or assessment", async () => {
    expect((await status("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f769999")).status).toBe(404);
    expect((await status("nope")).status).toBe(400);
    const first = await (await POST(req({ ...report, name: "Rahim" }))).text();
    await drain();
    const again = await (await POST(req({ ...report, name: "Rahim" }))).text();
    for (const text of [first, again, await (await status()).text()]) {
      expect(text).not.toContain("device_id");
      expect(text).not.toContain(report.device_id);
      expect(text).not.toContain("Rahim");
      expect(text).not.toContain("evidence");
      expect(text).not.toContain("mock");
    }
  });

  it("if scheduling after the response is impossible, the save still answers 200 and the task still runs", async () => {
    restoreRunner();
    restoreRunner = setAfterRunnerForTests(() => { throw new Error("after() outside a request scope"); });
    const res = await POST(req(report));
    expect(res.status).toBe(200);
    expect((await res.json()).assessment_status).toBe("pending");
    await vi.waitFor(() => expect(count("assessments")).toBe(1));
  });

  it("a repeat is the same POST: byte-identical receipt, one report, one assessment, its status ok, not run again", async () => {
    const firstText = await (await POST(req(report))).text();
    await drain();
    const againText = await (await POST(req({ ...report, note: "a different note" }))).text();
    expect(tasks).toHaveLength(0); // an ok assessment is not scheduled again
    await drain();
    const first = JSON.parse(firstText);
    const again = JSON.parse(againText);
    expect(JSON.stringify(again.receipt)).toBe(JSON.stringify(first.receipt));
    expect(again.assessment_status).toBe("ok");
    expect(count("reports")).toBe(1);
    expect(count("assessments")).toBe(1);
    const st = stored();
    expect(st.status === "ok" && st.stored.attempts_total).toBe(1);
  });

  it("repeats while the first is still pending share one provider call", async () => {
    const ai = await import("@/lib/ai");
    const real = ai.getProvider({ AI_PROVIDER: "mock" }).provider!;
    const assess = vi.fn(real.assess);
    vi.spyOn(ai, "getProvider").mockReturnValue({ provider: { ...real, assess }, reason: null });
    await POST(req(report));
    await POST(req(report));
    await POST(req(report));
    await drain();
    expect(assess).toHaveBeenCalledTimes(1);
    expect(count("assessments")).toBe(1);
  });

  it("with no provider configured the report is still saved and the assessment says unavailable, nothing is stored", async () => {
    vi.stubEnv("AI_PROVIDER", "off");
    const res = await POST(req(report));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.receipt.state).toBe("received");
    await drain();
    expect(await statusOf()).toBe("unavailable");
    const st = stored();
    expect(st).toMatchObject({ status: "unavailable", failure_reason: "not_configured", stored: null });
    // the safe fallback (invariant 6), never a guess
    expect(st.status === "unavailable" && st.assessment).toMatchObject({ incident_type: "unclassified", priority: "unknown", requires_human_review: true });
    expect(count("reports")).toBe(1);
    expect(count("assessments")).toBe(0);
    // a repeat now says unavailable straight away, not "pending"
    const again = await (await POST(req(report))).json();
    expect(again).toEqual({ receipt: expect.objectContaining({ id: ID, state: "received" }), assessment_status: "unavailable" });
  });

  it("if the assessment step throws after the response, the saved report stays and reads as unavailable (never a 5xx for the save)", async () => {
    const mod = await import("@/lib/assessments");
    vi.spyOn(mod, "assessReport").mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req(report));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.receipt.state).toBe("received");
    await drain();
    expect(await statusOf()).toBe("unavailable");
    expect(stored()).toMatchObject({ status: "unavailable", failure_reason: "assessment_error" });
    expect(count("reports")).toBe(1);
  });

  it("refuses bad input with 400 and stores nothing", async () => {
    expect((await POST(req({ ...report, id: "nope" }))).status).toBe(400);
    expect((await POST(req("{not json", true))).status).toBe(400);
    expect((await POST(req({ ...report, kind: "hazard", hazard_type: "blocked", edge_id: "999999-999999-0" }))).status).toBe(400);
    expect(count("reports")).toBe(0);
  });

  it("with no assessment the report's history still says so once, and its incident stays open for a human", async () => {
    vi.stubEnv("AI_PROVIDER", "off");
    await POST(req(report));
    await drain();
    await POST(req(report)); // the same report again
    await drain();
    const rows = getDb().prepare("select type, note from events where report_id = ? and incident_id is null order by id").all(ID) as { type: string; note: string | null }[];
    expect(rows.map((r) => r.type)).toEqual(["report_received", "assessment_unavailable"]);
    expect(rows[1].note).toBe("not_configured");
    expect((getDb().prepare("select i.status s from report_links l join incidents i on i.id = l.incident_id where l.report_id = ?").get(ID) as { s: string }).s).toBe("open");
  });

  it("with the mock the history reads: report received, incident opened, assessment generated", async () => {
    await POST(req(report));
    await drain();
    const types = (getDb().prepare("select type from events where report_id = ? order by id").all(ID) as { type: string }[]).map((r) => r.type);
    expect(types).toEqual(["report_received", "incident_opened", "assessment_generated"]);
  });

  it("other methods answer 405 with Allow and no-store", async () => {
    const res = await GET();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST, OPTIONS");
    expect((await OPTIONS()).headers.get("allow")).toBe("POST, OPTIONS");
  });
});
