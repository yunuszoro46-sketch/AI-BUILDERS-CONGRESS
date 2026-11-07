import { describe, expect, it } from "vitest";
import { nextDecisions, suggestTeam, type BoardIncident } from "./board";

// S8 part 1: the coordinator's "Do this next" list and the suggested team. Pure and deterministic: the same incidents
// and clock give the same list. Nothing here acts; every card is a decision a coordinator still takes.

const NOW = Date.parse("2026-11-07T12:00:00.000Z");
const minAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();
const inc = (o: Partial<BoardIncident> & { id: string }): BoardIncident => ({
  status: "open", priority: null, ai_suggested_priority: null, created_at: minAgo(1), updated_at: minAgo(1), report_count: 1, sources: 1,
  people_conflict: false, pending_suggestions: 0, location: { lat: 23.712, lon: 90.4 }, missions: [], ai: null, ...o,
});

describe("nextDecisions: which incidents need a coordinator, and in what order", () => {
  it("orders by priority (the coordinator's, else the AI's), then by how long it has waited, then by id", () => {
    const list = nextDecisions([
      inc({ id: "a", ai_suggested_priority: "medium", created_at: minAgo(30) }),
      inc({ id: "b", priority: "high", created_at: minAgo(2) }),
      inc({ id: "c", ai_suggested_priority: "urgent", created_at: minAgo(5) }),
      inc({ id: "d", priority: "high", created_at: minAgo(9) }),
      inc({ id: "e", created_at: minAgo(60) }),
      inc({ id: "f", priority: "low", ai_suggested_priority: "urgent", created_at: minAgo(1) }), // the coordinator's wins
    ], NOW);
    expect(list.map((d) => d.incidentId)).toEqual(["c", "d", "b", "a", "f", "e"]);
    expect(list.find((d) => d.incidentId === "c")).toMatchObject({ priority: "urgent", priorityByAi: true, waitingMin: 5 });
    expect(list.find((d) => d.incidentId === "f")).toMatchObject({ priority: "low", priorityByAi: false });
  });

  it("waiting counts from when the incident was opened; a later report or change does not reset it", () => {
    const [d] = nextDecisions([inc({ id: "i", created_at: minAgo(40), updated_at: minAgo(2) })], NOW);
    expect(d.waitingMin).toBe(40);
  });
  it("an approval waits from the team's completion report (the incident's last change)", () => {
    const [d] = nextDecisions([inc({ id: "i", status: "in_response", created_at: minAgo(90), updated_at: minAgo(3), missions: [{ id: "m", team: "T", status: "completion_reported" }] })], NOW);
    expect(d.waitingMin).toBe(3);
  });
  it("a card says when the AI suggests a decision that is still open", () => {
    expect(nextDecisions([inc({ id: "i", pending_suggestions: 2, ai_suggested_priority: "urgent" })], NOW)[0]).toMatchObject({ action: { kind: "request_mission" }, pendingSuggestions: 2 });
  });

  it("the same input gives the same list, whatever order it arrives in", () => {
    const xs = [inc({ id: "x", ai_suggested_priority: "high" }), inc({ id: "y", ai_suggested_priority: "high" }), inc({ id: "z" })];
    expect(nextDecisions(xs, NOW)).toEqual(nextDecisions([...xs].reverse(), NOW));
  });

  it("one primary action per incident, the next step in its lifecycle", () => {
    const action = (o: Partial<BoardIncident>) => nextDecisions([inc({ id: "i", ...o })], NOW)[0]?.action ?? null;
    expect(action({ missions: [{ id: "m1", team: "T", status: "completion_reported" }], status: "in_response" })).toEqual({ kind: "approve_completion", missionId: "m1" });
    expect(action({ pending_suggestions: 2 })).toEqual({ kind: "decide_suggestion" });
    // a rescue is never delayed by an AI suggestion: urgent with no team asks for a team first
    expect(action({ pending_suggestions: 2, ai_suggested_priority: "urgent" })).toEqual({ kind: "request_mission" });
    expect(action({ pending_suggestions: 1, status: "verified" })).toEqual({ kind: "request_mission" });
    expect(action({ ai_suggested_priority: "urgent" })).toEqual({ kind: "request_mission" }); // a rescue is never delayed for verification
    expect(action({ status: "verified" })).toEqual({ kind: "request_mission" });
    expect(action({})).toEqual({ kind: "review" }); // open, no coordinator priority yet
    expect(action({ priority: "medium" })).toEqual({ kind: "verify" });
  });

  it("leaves out incidents that need nothing from the coordinator right now", () => {
    const list = nextDecisions([
      inc({ id: "working", status: "in_response", missions: [{ id: "m", team: "T", status: "en_route" }] }),
      inc({ id: "resolved", status: "resolved" }),
      inc({ id: "dismissed", status: "dismissed" }),
      inc({ id: "closed", status: "closed" }),
      inc({ id: "merged", status: "merged" }),
      inc({ id: "done", status: "in_response", missions: [{ id: "m", team: "T", status: "completed" }] }),
    ], NOW);
    expect(list).toEqual([]);
  });

  it("carries the why: reports, sources, a people-count conflict, waiting time, and the AI's confidence and doubts", () => {
    const [d] = nextDecisions([inc({ id: "i", report_count: 6, sources: 2, people_conflict: true, created_at: minAgo(14), ai: { status: "ok", confidence: 0.65, uncertainty: ["reporter not sure"] } })], NOW);
    expect(d).toMatchObject({ reports: 6, sources: 2, conflict: true, waitingMin: 14, ai: { status: "ok", confidence: 0.65, uncertainty: ["reporter not sure"] } });
  });
});

describe("suggestTeam: the nearest free SIMULATED team, by straight-line distance from its base", () => {
  const at = { lat: 23.7086, lon: 90.4062 }; // Ahsan Manzil
  const lalbagh = { lat: 23.72162, lon: 90.39032, label: "Lalbagh Fire Station" };
  const kotowali = { lat: 23.70655, lon: 90.40886, label: "Kotowali Fire Station" };

  it("picks the nearest team with no active mission", () => {
    const s = suggestTeam([{ name: "A", active_missions: 0, base: lalbagh }, { name: "B", active_missions: 0, base: kotowali }], at);
    expect(s?.name).toBe("B");
    expect(s?.distance_m).toBeGreaterThan(300);
    expect(s?.distance_m).toBeLessThan(450);
  });
  it("skips busy teams even if they are nearer", () => {
    expect(suggestTeam([{ name: "A", active_missions: 0, base: lalbagh }, { name: "B", active_missions: 1, base: kotowali }], at)?.name).toBe("A");
  });
  it("a free team without a base (or an incident without a location) is suggested without a distance, after any team with one", () => {
    expect(suggestTeam([{ name: "Z", active_missions: 0, base: null }, { name: "A", active_missions: 0, base: lalbagh }], at)?.name).toBe("A");
    expect(suggestTeam([{ name: "Z", active_missions: 0, base: null }], at)).toEqual({ name: "Z", distance_m: null });
    expect(suggestTeam([{ name: "A", active_missions: 0, base: lalbagh }], null)).toEqual({ name: "A", distance_m: null });
  });
  it("no free team: no suggestion", () => {
    expect(suggestTeam([{ name: "A", active_missions: 2, base: lalbagh }], at)).toBeNull();
  });
});
