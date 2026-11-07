import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSeed, buildSurge, runSeed, SIMULATED_PREFIX as SCRIPT_PREFIX } from "../../scripts/seed-demo.mjs";
import { buildGrid } from "./grid";
import { mentionsWater } from "./flood";
import { closeDb, getDb } from "./db";
import { parseGraph } from "./graph";
import { isSimulated, SIMULATED_PREFIX } from "./simulated";
import { isUuid, validateReport } from "./validate";
import { areaById, distanceM, isInsideBbox } from "./areas";
import { POST as postReport } from "../app/api/report/route";
import { POST as postSubmit } from "../app/api/submit/route";
import { setAfterRunnerForTests } from "./after-response";

// T20: scripts/seed-demo.mjs posts simulated SOS and hazard reports through the real API.
// S3: it only reports. Its PIN-driven acknowledge/confirm/clear/locate step was retired with the verifier PIN and the
// locate beacon (verifying is a signed-in coordinator's action, invariant 9), and so were the tests of that step.

const root = path.resolve(import.meta.dirname, "../..");
const graphOf = (id: string) => JSON.parse(fs.readFileSync(path.join(root, `public/map/areas/${id}/graph.json`), "utf8"));
const graphJson = graphOf("old-dhaka");
const AREA = areaById("old-dhaka")!; // S8a: the main demo area
const BASE = new Date("2026-11-20T09:00:00.000Z");

// S8: the same rules hold for every area's seed: Shyamoli's generated set and Old Dhaka's written one.
describe.each(["shyamoli", "old-dhaka", "feni"])("buildSeed for %s", (areaId) => {
  const AREA = areaById(areaId)!;
  const graphJson = graphOf(areaId);
  const graph = parseGraph(graphJson);
  const seed = buildSeed({ graph: graphJson, area: AREA, seed: 1, now: BASE });
  it("every report passes the real validator", () => {
    for (const r of seed.reports) {
      const v = validateReport(r);
      expect(v.ok, JSON.stringify(r) + (v.ok ? "" : v.reason)).toBe(true);
    }
  });
  it("every report is labelled SIMULATED in its note, with the same prefix the dashboard looks for", () => {
    expect(SCRIPT_PREFIX).toBe(SIMULATED_PREFIX);
    for (const r of seed.reports) expect(isSimulated(r.note)).toBe(true);
  });
  it("all positions are inside the area, ids are unique lowercase UUIDs", () => {
    const ids = new Set<string>();
    for (const r of seed.reports) {
      expect(isInsideBbox(r.lat, r.lon, AREA.bbox)).toBe(true);
      expect(isUuid(r.id)).toBe(true);
      expect(isUuid(r.device_id)).toBe(true);
      ids.add(r.id);
    }
    expect(ids.size).toBe(seed.reports.length);
  });
  it("hazards sit on real edges of the area graph, and never carry profile fields", () => {
    const edges = new Set(graph.edges.map((e) => e.id));
    for (const r of seed.reports.filter((x: { kind: string }) => x.kind === "hazard")) {
      expect(edges.has(r.edge_id as string)).toBe(true);
      expect(r.name).toBeUndefined();
      expect(r.blood_group).toBeUndefined();
      expect(r.age).toBeUndefined();
    }
  });
  it("is deterministic: same seed and time, same reports; another seed, different ones", () => {
    const again = buildSeed({ graph: graphJson, area: AREA, seed: 1, now: BASE });
    expect(again.reports).toEqual(seed.reports);
    const other = buildSeed({ graph: graphJson, area: AREA, seed: 2, now: BASE });
    expect(other.reports.map((r: { id: string }) => r.id)).not.toEqual(seed.reports.map((r: { id: string }) => r.id));
  });
  it("created_at is never in the future of the base time", () => {
    for (const r of seed.reports) expect(Date.parse(r.created_at)).toBeLessThanOrEqual(BASE.getTime());
  });
  it("plans no verifier actions: the seed is reports only", () => {
    expect(Object.keys(seed)).toEqual(["seed", "reports"]);
  });
});

describe("buildSeed for Shyamoli (generated)", () => {
  const seed = buildSeed({ graph: graphOf("shyamoli"), area: areaById("shyamoli")!, seed: 1, now: BASE });
  it("makes a mix of SOS and hazard reports", () => {
    expect(seed.reports.filter((r: { kind: string }) => r.kind === "sos").length).toBeGreaterThanOrEqual(6);
    expect(seed.reports.filter((r: { kind: string }) => r.kind === "hazard").length).toBeGreaterThanOrEqual(5);
  });
  it("some SOS reports carry a fictional profile", () => {
    expect(seed.reports.some((r: { name?: string }) => r.name)).toBe(true);
  });
});

// S8 part 1: a small written set in real Old Dhaka lanes (earthquake). F1: the same for Feni (flood, Aug 2024 style).
// The full scenario is S10.
describe.each([
  ["old-dhaka", /\b(collapsed|injured|smoke)\b/i, /\b(manush|venge|atka|ache|pashe)\b/i],
  ["feni", /\b(water|roof|flooded)\b/i, /\b(pani|chad|nouka|manush|pashe)\b/i],
] as const)("buildSeed for %s (written)", (areaId, english, banglish) => {
  const graphJson = graphOf(areaId);
  const seed = buildSeed({ graph: graphJson, area: areaById(areaId)!, seed: 1, now: BASE });
  const sos = seed.reports.filter((r: { kind: string }) => r.kind === "sos");
  const nodes = parseGraph(graphJson).nodes;
  type R = { lat: number; lon: number; note: string; people?: string };

  it("has 8 to 12 reports, SOS and road hazards", () => {
    expect(seed.reports.length).toBeGreaterThanOrEqual(8);
    expect(seed.reports.length).toBeLessThanOrEqual(12);
    expect(sos.length).toBeGreaterThanOrEqual(6);
    expect(seed.reports.some((r: { kind: string }) => r.kind === "hazard")).toBe(true);
  });
  it("notes are in Bangla, English and Banglish", () => {
    const notes = seed.reports.map((r: R) => r.note);
    expect(notes.some((n: string) => /[ঀ-৿]/u.test(n))).toBe(true);
    expect(notes.some((n: string) => english.test(n))).toBe(true);
    expect(notes.some((n: string) => !/[ঀ-৿]/u.test(n) && banglish.test(n))).toBe(true);
  });
  it("every SOS stands on a real lane: within 25 m of a node of the area's street graph", () => {
    for (const r of sos as R[]) {
      const nearest = Math.min(...[...nodes.values()].map((n) => distanceM(r.lat, r.lon, n.lat, n.lon)));
      expect(nearest, r.note).toBeLessThan(25);
    }
  });
  it("road hazards sit on street segments long enough to see on the map (40 m or more), at a point on the street", () => {
    const edges = new Map((graphJson.edges as { id: string; len_m: number; u: number; v: number; geom?: [number, number][] }[]).map((e) => [e.id, e]));
    for (const h of seed.reports.filter((r: { kind: string }) => r.kind === "hazard") as { edge_id: string; lat: number; lon: number }[]) {
      const e = edges.get(h.edge_id)!;
      expect(e.len_m).toBeGreaterThanOrEqual(40);
      const pts = e.geom ?? [nodes.get(e.u)!, nodes.get(e.v)!].map((n) => [n.lat, n.lon] as [number, number]);
      const nearest = Math.min(...pts.map(([la, lo]) => distanceM(h.lat, h.lon, la, lo)));
      expect(nearest).toBeLessThan(e.len_m / 2 + 1);
    }
  });

  it("one building has several reports from different phones that disagree on the people count", () => {
    const clusters = (sos as (R & { device_id: string })[]).map((a) => (sos as (R & { device_id: string })[]).filter((b) => distanceM(a.lat, a.lon, b.lat, b.lon) < 25));
    const building = clusters.find((c) => c.length >= 3 && new Set(c.map((r) => r.device_id)).size >= 2);
    expect(building).toBeDefined();
    const people = new Set(building!.map((r) => r.people));
    expect(people.has("1") && people.has("6+")).toBe(true);
  });
});

describe("buildSurge (M-E demo: --surge): 5 SIMULATED SOS about water in one Feni cell, just now", () => {
  const FENI = areaById("feni")!;
  const surge = buildSurge({ graph: graphOf("feni"), area: FENI, seed: 1, now: BASE });
  it("5 valid SOS, labelled SIMULATED, all in one 250 m cell, from 5 phones, all about water", () => {
    expect(surge.reports).toHaveLength(5);
    for (const r of surge.reports) {
      expect(validateReport(r).ok).toBe(true);
      expect(isSimulated(r.note)).toBe(true);
      expect(r.kind).toBe("sos");
      expect(mentionsWater(r.note)).toBe(true);
    }
    const { cellAt } = buildGrid(FENI.bbox);
    expect(new Set(surge.reports.map((r: { lat: number; lon: number }) => cellAt(r.lat, r.lon))).size).toBe(1);
    expect(new Set(surge.reports.map((r: { device_id: string }) => r.device_id)).size).toBe(5);
  });
  it("shares no id with Feni's seed; another --seed gives new ids (to run it again in a demo)", () => {
    const base = new Set(buildSeed({ graph: graphOf("feni"), area: FENI, seed: 1, now: BASE }).reports.map((r: { id: string }) => r.id));
    expect(surge.reports.some((r: { id: string }) => base.has(r.id))).toBe(false);
    expect(buildSurge({ graph: graphOf("feni"), area: FENI, seed: 2, now: BASE }).reports[0].id).not.toBe(surge.reports[0].id);
  });
});

describe("buildSeed for Feni (F1: flood, 10 to 12 SIMULATED reports)", () => {
  const seed = buildSeed({ graph: graphOf("feni"), area: areaById("feni")!, seed: 1, now: BASE });
  const notes = seed.reports.map((r: { note: string }) => r.note).join("\n");
  it("shares no report or phone id with Old Dhaka's seed, so both can be seeded into one database (a repeat id stores nothing)", () => {
    const od = buildSeed({ graph: graphOf("old-dhaka"), area: areaById("old-dhaka")!, seed: 1, now: BASE });
    const ids = (x: { reports: { id: string; device_id: string }[] }) => new Set(x.reports.flatMap((r) => [r.id, r.device_id]));
    const odIds = ids(od);
    expect([...ids(seed)].filter((i) => odIds.has(i))).toEqual([]);
  });
  it("has 10 to 12 reports", () => {
    expect(seed.reports.length).toBeGreaterThanOrEqual(10);
    expect(seed.reports.length).toBeLessThanOrEqual(12);
  });
  it("tells of water rising, people on roofs and an elderly person who cannot move; road hazards are floods", () => {
    expect(notes).toMatch(/water rising|পানি বাড়ছে|pani bere/i);
    expect(notes).toMatch(/roof|ছাদে|chade/i);
    expect(notes).toMatch(/elderly|বয়স্ক|hatte pare na/i);
    for (const h of seed.reports.filter((r: { kind: string }) => r.kind === "hazard")) expect(h.hazard_type).toBe("flood");
  });
});

// The real route handlers answer a fake fetch, so no server or network is needed.
const calls: string[] = [];
const route = async (url: string, init: RequestInit = {}) => {
  const u = new URL(url);
  const headers = new Headers(init.headers);
  const request = new Request(url, { ...init, headers });
  if (u.pathname === "/api/report") return postReport(request);
  calls.push(`${init.method ?? "GET"} ${u.pathname}`); // anything else the script tries to reach
  return new Response("{}", { status: 404 });
};

describe("runSeed against the real handlers", () => {
  beforeEach(() => { calls.length = 0; closeDb(); });
  afterEach(() => { closeDb(); vi.unstubAllEnvs(); });
  const seed = buildSeed({ graph: graphJson, area: AREA, seed: 1, now: BASE });
  const count = () => (getDb().prepare("select count(*) c from reports").get() as { c: number }).c;

  it("posts everything: all 200, all stored, every row labelled", async () => {
    const out = await runSeed({ fetch: route, gateway: "http://gw.test", seed });
    expect(out.posted).toBe(seed.reports.length);
    expect(out.failed).toBe(0);
    expect(count()).toBe(seed.reports.length);
    const notes = getDb().prepare("select note from reports").all() as { note: string }[];
    expect(notes.every((n) => isSimulated(n.note))).toBe(true);
  });
  it("running it twice adds nothing and the receipts are byte-identical", async () => {
    const a = await runSeed({ fetch: route, gateway: "http://gw.test", seed });
    const b = await runSeed({ fetch: route, gateway: "http://gw.test", seed });
    expect(count()).toBe(seed.reports.length);
    expect(b.receipts).toEqual(a.receipts);
  });
  it("only posts reports: calls nothing but /api/report and changes no report's state", async () => {
    await runSeed({ fetch: route, gateway: "http://gw.test", seed });
    expect(calls).toEqual([]);
    expect((getDb().prepare("select count(*) c from reports where state != 'received'").get() as { c: number }).c).toBe(0);
  });
  it("a gateway that is down is reported, not thrown", async () => {
    const down = async () => { throw new TypeError("connect ECONNREFUSED"); };
    const out = await runSeed({ fetch: down, gateway: "http://gw.test", seed });
    expect(out.posted).toBe(0);
    expect(out.failed).toBe(seed.reports.length);
    expect(out.errors).toHaveLength(seed.reports.length);
  });
});

// S8 (owner, 7 Nov): with --assess, the AI (mock) suggests linking the Shakhari Bazar building's reports, so a coordinator
// can join them in /ops with one click per suggestion. Nothing is linked automatically.
describe("the seeded building gets AI link suggestions (Old Dhaka, --assess)", () => {
  let tasks: (() => Promise<unknown>)[] = [];
  let restore: () => void;
  beforeEach(() => {
    vi.stubEnv("AI_PROVIDER", "mock");
    closeDb();
    tasks = [];
    restore = setAfterRunnerForTests((task) => { tasks.push(task); });
  });
  afterEach(() => { restore(); closeDb(); vi.unstubAllEnvs(); });
  const both = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const request = new Request(url, { ...init, headers: new Headers(init.headers) });
    const res = u.pathname === "/api/submit" ? await postSubmit(request) : await postReport(request);
    while (tasks.length) { const t = tasks; tasks = []; for (const task of t) await task(); } // as after() does, in order
    return res;
  };

  it("the building's reports are joined by pending link suggestions into one group; none is linked yet", async () => {
    const seed = buildSeed({ graph: graphJson, area: AREA, seed: 1, now: BASE });
    await runSeed({ fetch: both, gateway: "http://gw.test", seed, assess: true });
    const building = (seed.reports as { id: string; note: string }[]).filter((r) => /Shakhari|শাঁখারী|collapsed building/i.test(r.note)).map((r) => r.id);
    expect(building).toHaveLength(4);
    const links = getDb().prepare("select report_id, target_report_id, decision from suggestions where kind = 'link'").all() as { report_id: string; target_report_id: string; decision: string | null }[];
    // union the suggested links; all four reports must end up in one group
    const parent = new Map(building.map((id) => [id, id]));
    const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
    for (const l of links) if (parent.has(l.report_id) && parent.has(l.target_report_id)) parent.set(find(l.report_id), find(l.target_report_id));
    expect(new Set(building.map(find)).size).toBe(1);
    expect(links.every((l) => l.decision === null)).toBe(true);
    const incidents = new Set(building.map((id) => (getDb().prepare("select incident_id from report_links where report_id = ?").get(id) as { incident_id: string }).incident_id));
    expect(incidents.size).toBe(4); // not linked automatically
  });
});
