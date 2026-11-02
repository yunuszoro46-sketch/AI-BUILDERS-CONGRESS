import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSeed, runSeed, SIMULATED_PREFIX as SCRIPT_PREFIX } from "../../scripts/seed-demo.mjs";
import { closeDb, getDb } from "./db";
import { parseGraph } from "./graph";
import { isSimulated, SIMULATED_PREFIX } from "./simulated";
import { isUuid, validateReport } from "./validate";
import { WARD, isInsideBbox } from "./ward";
import { POST as postAlert } from "../app/api/alert/[id]/route";
import { POST as postReport } from "../app/api/report/route";
import { GET as getReports } from "../app/api/reports/route";
import { POST as postVerify } from "../app/api/verify/[id]/route";

// T20: scripts/seed-demo.mjs posts simulated SOS and hazard reports through the real API.

const root = path.resolve(import.meta.dirname, "../..");
const graphJson = JSON.parse(fs.readFileSync(path.join(root, "public/graph.json"), "utf8"));
const graph = parseGraph(graphJson);
const BASE = new Date("2026-11-20T09:00:00.000Z");
const PIN = "seed-pin-12345";

describe("buildSeed", () => {
  const seed = buildSeed({ graph: graphJson, ward: WARD, seed: 1, now: BASE });
  it("makes a mix of SOS and hazard reports", () => {
    const sos = seed.reports.filter((r: { kind: string }) => r.kind === "sos");
    const haz = seed.reports.filter((r: { kind: string }) => r.kind === "hazard");
    expect(sos.length).toBeGreaterThanOrEqual(6);
    expect(haz.length).toBeGreaterThanOrEqual(5);
  });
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
  it("all positions are inside the ward, ids are unique lowercase UUIDs", () => {
    const ids = new Set<string>();
    for (const r of seed.reports) {
      expect(isInsideBbox(r.lat, r.lon, WARD.bbox)).toBe(true);
      expect(isUuid(r.id)).toBe(true);
      expect(isUuid(r.device_id)).toBe(true);
      ids.add(r.id);
    }
    expect(ids.size).toBe(seed.reports.length);
  });
  it("hazards sit on real edges of the ward graph, and never carry profile fields", () => {
    const edges = new Set(graph.edges.map((e) => e.id));
    for (const r of seed.reports.filter((x: { kind: string }) => x.kind === "hazard")) {
      expect(edges.has(r.edge_id as string)).toBe(true);
      expect(r.name).toBeUndefined();
      expect(r.blood_group).toBeUndefined();
      expect(r.age).toBeUndefined();
    }
  });
  it("some SOS reports carry a fictional profile", () => {
    expect(seed.reports.some((r: { name?: string }) => r.name)).toBe(true);
  });
  it("is deterministic: same seed and time, same reports; another seed, different ones", () => {
    const again = buildSeed({ graph: graphJson, ward: WARD, seed: 1, now: BASE });
    expect(again.reports).toEqual(seed.reports);
    const other = buildSeed({ graph: graphJson, ward: WARD, seed: 2, now: BASE });
    expect(other.reports.map((r: { id: string }) => r.id)).not.toEqual(seed.reports.map((r: { id: string }) => r.id));
  });
  it("created_at is never in the future of the base time", () => {
    for (const r of seed.reports) expect(Date.parse(r.created_at)).toBeLessThanOrEqual(BASE.getTime());
  });
  it("plans verifier actions that match the report kinds", () => {
    for (const a of seed.verifier) {
      const r = seed.reports.find((x: { id: string }) => x.id === a.id)!;
      if (a.action === "acknowledged" || a.action === "locate") expect(r.kind).toBe("sos");
      else expect(r.kind).toBe("hazard");
    }
    expect(seed.verifier.length).toBeGreaterThan(0);
  });
});

// The real route handlers answer a fake fetch, so no server or network is needed.
const route = async (url: string, init: RequestInit = {}) => {
  const u = new URL(url);
  const headers = new Headers(init.headers);
  const request = new Request(url, { ...init, headers });
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  const id = u.pathname.split("/")[3];
  if (u.pathname === "/api/report") return postReport(request);
  if (u.pathname.startsWith("/api/verify/")) return postVerify(request, ctx(id));
  if (u.pathname.startsWith("/api/alert/")) return postAlert(request, ctx(id));
  return new Response("{}", { status: 404 });
};

describe("runSeed against the real handlers", () => {
  beforeEach(() => { vi.stubEnv("VERIFIER_PIN", PIN); closeDb(); });
  afterEach(() => { closeDb(); vi.unstubAllEnvs(); });
  const seed = buildSeed({ graph: graphJson, ward: WARD, seed: 1, now: BASE });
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
  it("with the PIN it also acknowledges, confirms, clears and asks to locate, through the real routes", async () => {
    const out = await runSeed({ fetch: route, gateway: "http://gw.test", seed, pin: PIN });
    expect(out.verifier_failed).toBe(0);
    const rows = (await (await getReports(new Request("http://gw.test/api/reports", { headers: { "x-verifier-pin": PIN } }))).json()).reports;
    expect(rows.some((r: { state: string }) => r.state === "acknowledged")).toBe(true);
    expect(rows.some((r: { state: string }) => r.state === "confirmed")).toBe(true);
    expect(rows.some((r: { state: string }) => r.state === "cleared")).toBe(true);
    expect(rows.some((r: { locate_requested_at: string | null }) => r.locate_requested_at)).toBe(true);
    // Run again: verifier steps are repeats and change nothing.
    const again = await runSeed({ fetch: route, gateway: "http://gw.test", seed, pin: PIN });
    expect(again.verifier_failed).toBe(0);
  });
  it("without a PIN it skips verifier actions and says so", async () => {
    const out = await runSeed({ fetch: route, gateway: "http://gw.test", seed });
    expect(out.verifier_skipped).toBe(true);
    expect((getDb().prepare("select count(*) c from reports where state != 'received'").get() as { c: number }).c).toBe(0);
  });
  it("a gateway that is down is reported, not thrown, and the log never contains the PIN", async () => {
    const down = async () => { throw new TypeError("connect ECONNREFUSED"); };
    const out = await runSeed({ fetch: down, gateway: "http://gw.test", seed, pin: PIN });
    expect(out.posted).toBe(0);
    expect(out.failed).toBe(seed.reports.length);
    expect(JSON.stringify(out)).not.toContain(PIN);
  });
});
