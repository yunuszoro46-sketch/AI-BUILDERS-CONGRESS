import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAfterRunnerForTests } from "@/lib/after-response";
import { resetAssessLimiter } from "@/lib/assessments";
import { closeDb, getDb } from "@/lib/db";
import { GET as list } from "./incidents/route";
import { GET, POST, PUT } from "./incidents/[id]/review/route";
import { POST as submit } from "./submit/route";

// T2: coordinator actions. Each action appends one timeline event; transitions are checked on the server; the stored
// AI assessment and the original report are never changed. (Passphrase protection is T3.)

const ID = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760001";
const report = { id: ID, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note: "fire on the third floor" };
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) });
const act = (body: unknown, id = ID) => POST(new Request("http://x/api/incidents/" + id + "/review", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }), ctx(id));

// AI-3b: the assessment runs after /api/submit answers. Here every scheduled task is held and awaited by settle().
let tasks: (() => Promise<unknown>)[] = [];
let restoreRunner = () => {};
const settle = async () => { while (tasks.length) { const t = tasks; tasks = []; await Promise.all(t.map((f) => f())); } };

beforeEach(async () => {
  vi.stubEnv("AI_PROVIDER", "mock");
  closeDb();
  resetAssessLimiter();
  tasks = [];
  restoreRunner = setAfterRunnerForTests((f) => { tasks.push(f); });
  await submit(new Request("http://x/api/submit", { method: "POST", body: JSON.stringify(report) }));
  await settle();
});
afterEach(async () => { await settle(); restoreRunner(); closeDb(); vi.unstubAllEnvs(); });

describe("GET /api/incidents/:id/review", () => {
  it("returns the status and the timeline, oldest first", async () => {
    const body = await (await GET(new Request("http://x"), ctx())).json();
    expect(body.review_status).toBe("review_pending");
    expect(body.events.map((e: { type: string }) => e.type)).toEqual(["submitted", "assessment_generated", "review_pending"]);
  });
  it("404 for an unknown id, 400 for a malformed one", async () => {
    expect((await GET(new Request("http://x"), ctx("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f769999"))).status).toBe(404);
    expect((await GET(new Request("http://x"), ctx("nope"))).status).toBe(400);
  });
});

describe("POST /api/incidents/:id/review", () => {
  it("walks mark_reviewed -> add_note -> set_next_action -> close, one event each", async () => {
    for (const [action, note, status] of [["mark_reviewed", undefined, "human_reviewed"], ["add_note", "caller confirmed fire", "human_reviewed"], ["set_next_action", "send crew 2 to the east stair", "action_noted"], ["close", "handled by fire service", "closed"]] as const) {
      const res = await act({ action, actor: "Coordinator A", note });
      expect(res.status, action).toBe(200);
      expect((await res.json()).review_status).toBe(status);
    }
    const body = await (await GET(new Request("http://x"), ctx())).json();
    expect(body.events.map((e: { type: string }) => e.type).slice(3)).toEqual(["human_reviewed", "note_added", "action_noted", "closed"]);
    expect(body.events[3].actor).toBe("Coordinator A");
  });

  it("409 for an illegal transition and nothing is written", async () => {
    const res = await act({ action: "close", actor: "A", note: "too early" });
    expect(res.status).toBe(409);
    expect((await (await GET(new Request("http://x"), ctx())).json()).events).toHaveLength(3);
  });

  it("409 for any action after close, notes included", async () => {
    await act({ action: "mark_reviewed", actor: "A" });
    await act({ action: "close", actor: "A", note: "done" });
    expect((await act({ action: "add_note", actor: "A", note: "late" })).status).toBe(409);
    expect((await act({ action: "mark_reviewed", actor: "A" })).status).toBe(409);
  });

  it("400 for bad input: unknown action, missing actor, missing note, long note, bad json, non-object", async () => {
    for (const body of [{ action: "delete", actor: "A" }, { action: "mark_reviewed" }, { action: "add_note", actor: "A" }, { action: "add_note", actor: "A", note: "x".repeat(1001) }, "{not json", "[]", { action: "constructor", actor: "A" }]) {
      expect((await act(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await (await GET(new Request("http://x"), ctx())).json()).events).toHaveLength(3);
  });

  it("404 for an unknown report, 400 for a malformed id", async () => {
    expect((await act({ action: "mark_reviewed", actor: "A" }, "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f769999")).status).toBe(404);
    expect((await act({ action: "mark_reviewed", actor: "A" }, "nope")).status).toBe(400);
  });

  it("never changes the report or the stored AI assessment", async () => {
    const db = getDb();
    const strip = (r: object) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "review_status"));
    const before = { r: strip(db.prepare("select * from reports where id = ?").get(ID) as object), a: db.prepare("select * from assessments where report_id = ?").all(ID) };
    await act({ action: "mark_reviewed", actor: "A" });
    await act({ action: "set_next_action", actor: "A", note: "go" });
    const after = { r: strip(db.prepare("select * from reports where id = ?").get(ID) as object), a: db.prepare("select * from assessments where report_id = ?").all(ID) };
    expect(after).toEqual(before);
  });

  it("the feed shows the new review_status", async () => {
    await act({ action: "mark_reviewed", actor: "A" });
    const feed = await (await list()).json();
    expect(feed.incidents[0].review_status).toBe("human_reviewed");
  });

  it("other methods answer 405", async () => {
    expect((await PUT()).status).toBe(405);
  });
});
