import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { isKnownEdge, resetGraphCache } from "@/lib/graph-edges";
import { errorCounts, resetErrorCounts } from "@/lib/http";
import { validateReport } from "@/lib/validate";
import { EDGE_A, EDGE_B, reversed } from "@/lib/__fixtures__/edges";
import { POST as postReport } from "./report/route";
import { GET as getReady } from "./ready/route";
import { signedIn } from "./__helpers__/session";
import { GET as getHazards } from "./ops/hazards/route";

// R12: a hazard's edge_id must be the canonical "min-max-key" id of an edge that exists in an area graph (S8a).
// The wire format and the error shape ({error: "invalid_report", reason}) are unchanged.

const base = {
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668,
  accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0",
};
const ID = (n: number) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f70${String(n).padStart(4, "0")}`;
const hazard = (n: number, edge_id: unknown) => ({ ...base, id: ID(n), kind: "hazard", hazard_type: "blocked", edge_id });
const post = (b: unknown) => postReport(new Request("http://gateway.test/api/report", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }));
const rows = () => (getDb().prepare("select count(*) c from reports").get() as { c: number }).c;

const tmpDirs: string[] = [];
const tmpGraph = (graph: object) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-graph-"));
  tmpDirs.push(dir);
  const file = path.join(dir, "graph.json");
  fs.writeFileSync(file, JSON.stringify(graph));
  return file;
};
const tiny = (...ids: string[]) => ({
  nodes: [[1, 23.76, 90.36], [2, 23.77, 90.37], [3, 23.78, 90.38]],
  edges: ids.map((id) => { const [u, v] = id.split("-").map(Number); return { id, u, v, len_m: 100 }; }),
});

beforeEach(() => { closeDb(); resetGraphCache(); resetErrorCounts(); });
afterEach(() => {
  closeDb(); resetGraphCache(); vi.unstubAllEnvs(); vi.restoreAllMocks();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("edge_id shape (validateReport, no graph needed)", () => {
  const v = (edge_id: unknown) => validateReport(hazard(1, edge_id));
  it("accepts a canonical id and trims surrounding whitespace", () => {
    expect(v(EDGE_A).ok).toBe(true);
    const r = v(`  ${EDGE_A}\t\n`);
    expect(r.ok && r.report.edge_id).toBe(EDGE_A);
  });
  it.each([
    ["blank", ""],
    ["spaces only", "    "],
    ["tab and newline only", "\t\n"],
    ["no key", "123-456"],
    ["missing endpoint", "123--0"],
    ["missing key digits", "123-456-"],
    ["non-numeric endpoint", "abc-456-0"],
    ["non-numeric key", "123-456-x"],
    ["negative number", "-5-456-0"],
    ["decimal", "1.5-2-0"],
    ["extra segment", "1-2-0-9"],
    ["space inside", "1 -2-0"],
    ["equal endpoints", "5-5-0"],
    ["reversed endpoints", "456-123-0"],
    ["leading plus", "+1-2-0"],
    ["unicode digits", "١-٢-٠"],
    ["leading zeros on a node id", "001-2-0"],
    ["leading zeros on the key", "1-2-000"],
    ["zero node id", "0-5-0"],
    ["too long", "1".repeat(70) + "-2-0"],
    ["number", 123],
    ["object", { id: "1-2-0" }],
    ["array", ["1-2-0"]],
    ["null", null],
  ])("rejects %s", (_name, value) => {
    const r = v(value);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/^edge_id:/);
  });
  it("an sos still may not carry an edge_id at all", () => {
    const r = validateReport({ ...base, id: ID(2), kind: "sos", edge_id: EDGE_A });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("edge_id: not allowed on an sos report");
  });
});

describe("POST /api/report: the edge must exist in the ward graph", () => {
  it("a known edge: 200, stored", async () => {
    expect((await post(hazard(1, EDGE_A))).status).toBe(200);
    expect(rows()).toBe(1);
  });
  it("an id with surrounding whitespace is stored trimmed", async () => {
    expect((await post(hazard(1, `  ${EDGE_B} `))).status).toBe(200);
    expect((getDb().prepare("select edge_id from reports").get() as { edge_id: string }).edge_id).toBe(EDGE_B);
    const h = (await (await getHazards(new Request("http://gateway.test/api/ops/hazards", { headers: signedIn() }))).json()).hazards; // S3: coordinator only
    expect(h.map((x: { edge_id: string }) => x.edge_id)).toEqual([EDGE_B]);
  });
  it("a syntactically valid edge that is not in the graph: 400 invalid_report naming edge_id, nothing stored", async () => {
    const res = await post(hazard(1, "1-2-0"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_report", reason: "edge_id: not an edge of the ward graph" });
    expect(rows()).toBe(0);
    expect((getDb().prepare("select count(*) c from report_events").get() as { c: number }).c).toBe(0);
  });
  it("a real edge with a key that does not exist is refused", async () => {
    const [a, b] = EDGE_A.split("-");
    expect((await post(hazard(1, `${a}-${b}-7`))).status).toBe(400);
  });
  it("the same street written the other way round is refused, not normalised", async () => {
    const res = await post(hazard(1, reversed(EDGE_A)));
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toMatch(/^edge_id:/);
    expect(rows()).toBe(0);
  });
  it.each(["", "   ", "abc", "1-2", { x: 1 }, "9".repeat(200)])("refuses %j", async (v) => {
    const res = await post(hazard(1, v));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_report");
    expect(rows()).toBe(0);
  });
  it("a repeat of an already-stored report still returns the original receipt (checked before the edge is rechecked)", async () => {
    const a = await (await post(hazard(1, EDGE_A))).text();
    expect(await (await post(hazard(1, EDGE_A))).text()).toBe(a);
  });
  it("a repeat of a stored report still gets its original receipt after the graph changes and no longer has that edge", async () => {
    const first = await (await post(hazard(1, EDGE_A))).text();
    vi.stubEnv("GRAPH_PATH", tmpGraph(tiny("1-2-0")));
    resetGraphCache();
    expect(await (await post(hazard(1, EDGE_A))).text()).toBe(first); // repeat: receipt, not a new check
    expect((await post(hazard(2, EDGE_A))).status).toBe(400); // a new report on that edge is refused now
  });
  it("an SOS never needs the graph, even when the graph file is missing", async () => {
    vi.stubEnv("GRAPH_PATH", "/nonexistent/graph.json");
    resetGraphCache();
    const res = await post({ ...base, id: ID(3), kind: "sos" });
    expect(res.status).toBe(200);
  });
  it("if the graph file cannot be read a hazard gets 503 (the phone retries), never a silent accept", async () => {
    vi.stubEnv("GRAPH_PATH", "/nonexistent/graph.json");
    resetGraphCache();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post(hazard(1, EDGE_A));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(rows()).toBe(0);
    // It is logged as an outage with the graph's own code, not as a bug in our code.
    expect(err.mock.calls).toEqual([["[quakeshield] /api/report 503 QS_GRAPH"]]);
    expect(errorCounts()).toEqual({ outage: 1, defect: 0 });
  });
  it("a graph file that is not a valid graph is also 503", async () => {
    vi.stubEnv("GRAPH_PATH", tmpGraph({ nodes: [], edges: "no" }));
    resetGraphCache();
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(hazard(1, EDGE_A))).status).toBe(503);
  });
});

describe("the graph file is re-read when it changes (a rebuilt graph.json needs no restart)", () => {
  it("a newly added edge becomes known and a removed edge stops being known", () => {
    const file = tmpGraph(tiny("1-2-0"));
    vi.stubEnv("GRAPH_PATH", file);
    expect(isKnownEdge("1-2-0")).toBe(true);
    expect(isKnownEdge("2-3-0")).toBe(false);
    fs.writeFileSync(file, JSON.stringify(tiny("2-3-0")));
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(file, later, later);
    expect(isKnownEdge("2-3-0")).toBe(true);
    expect(isKnownEdge("1-2-0")).toBe(false);
  });
  it("a graph that becomes unreadable fails closed instead of using the old copy", () => {
    const file = tmpGraph(tiny("1-2-0"));
    vi.stubEnv("GRAPH_PATH", file);
    expect(isKnownEdge("1-2-0")).toBe(true);
    fs.rmSync(file);
    expect(() => isKnownEdge("1-2-0")).toThrow(/area graph/);
  });
});

describe("GET /api/ready also needs the graph", () => {
  it("is ready with the real graph", async () => {
    expect((await getReady()).status).toBe(200);
  });
  it("is 503 when the graph cannot be loaded", async () => {
    vi.stubEnv("GRAPH_PATH", "/nonexistent/graph.json");
    resetGraphCache();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await getReady();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: "not_ready" });
  });
});
