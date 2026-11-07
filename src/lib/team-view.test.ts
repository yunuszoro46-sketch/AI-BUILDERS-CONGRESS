import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { distanceM } from "./areas";
import { parseGraph } from "./graph";
import { canSignal, clockOffsetMs, SIGNAL_NEAR_M, STALE_MIN, teamLine, teamShort, walkPoints } from "./team-view";
import { uiText } from "./strings";

// S8b: what the citizen's page says about the team (CLAUDE.md invariant 7 as amended, owner 7 Nov), when "Signal the
// team" appears, and the SIMULATED demo walk along the real street graph. Pure.

const NOW = Date.parse("2026-11-07T12:00:00.000Z");
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();
const base = { team: "Rescue Unit Heron", simulated: true as const, distance_kind: "straight_line" as const, team_position: { lat: 23.71, lon: 90.40, source: "simulated" as const } };

describe("teamLine (invariant 7: a team is 'on the way' only when it marked itself en route)", () => {
  it("en route: the team is on the way, about N m and N min, labelled estimate, updated N s ago", () => {
    const l = teamLine({ ...base, state: "en_route", distance_m: 450, eta_min: 6, updated_at: ago(20) }, NOW)!;
    expect(l.headline).toEqual({ key: "tv_on_the_way", vars: { team: "Rescue Unit Heron" } });
    expect(l.detail).toEqual({ key: "tv_distance", vars: { m: 450, min: 6 } });
    expect(l.age).toEqual({ key: "tv_updated_s", vars: { n: 20 }, stale: false });
    expect(uiText("tv_on_the_way", "en", { team: "Rescue Unit Heron" })).toBe("Rescue Unit Heron is on the way");
    expect(uiText("tv_distance", "en", { m: 450, min: 6 })).toBe("about 450 m, about 6 min (estimate, straight line)");
  });
  it(`exactly ${STALE_MIN} minutes is not yet out of date; older is`, () => {
    expect(teamLine({ ...base, state: "en_route", distance_m: 450, eta_min: 6, updated_at: ago(STALE_MIN * 60) }, NOW)!.age!.stale).toBe(false);
    expect(teamLine({ ...base, state: "en_route", distance_m: 450, eta_min: 6, updated_at: ago(STALE_MIN * 60 + 1) }, NOW)!.age!.stale).toBe(true);
  });
  it(`an update older than ${STALE_MIN} minutes says it may be out of date`, () => {
    const l = teamLine({ ...base, state: "en_route", distance_m: 450, eta_min: 6, updated_at: ago(12 * 60) }, NOW)!;
    expect(l.age).toEqual({ key: "tv_stale", vars: { n: 12 }, stale: true });
    expect(uiText("tv_stale", "en", { n: 12 })).toBe("Last team update 12 min ago; it may be out of date");
  });
  it("on site, completed and aborted say what the owner wrote, and do not just disappear", () => {
    expect(teamLine({ ...base, state: "on_site", distance_m: 30, eta_min: null, updated_at: ago(5) }, NOW)!.headline.key).toBe("tv_arrived");
    expect(uiText("tv_arrived", "en", { team: "Rescue Unit Heron" })).toBe("Rescue Unit Heron has arrived nearby.");
    expect(teamLine({ ...base, state: "completed", distance_m: null, eta_min: null, team_position: null, updated_at: ago(5) }, NOW)!.headline.key).toBe("tv_complete");
    expect(uiText("tv_complete", "en")).toBe("The team marked this rescue as complete.");
    expect(teamLine({ ...base, state: "aborted", distance_m: null, eta_min: null, team_position: null, updated_at: ago(5) }, NOW)!.headline.key).toBe("tv_stopped");
    expect(uiText("tv_stopped", "en")).toBe("The team's mission was stopped. Your report is still with the coordinators.");
  });
  it("no mission: nothing at all", () => {
    expect(teamLine(null, NOW)).toBeNull();
  });
  it("every new line has Bangla, and none says 'help is coming' (or the other banned words)", () => {
    for (const k of ["tv_on_the_way", "tv_distance", "tv_updated_s", "tv_updated_min", "tv_stale", "tv_arrived", "tv_complete", "tv_stopped", "tv_simulated", "tv_signal", "tv_signalling", "tv_signal_stop", "tv_signal_note", "tv_team_dot", "tv_your_pin"]) {
      expect(uiText(k, "bn"), k).toMatch(/[ঀ-৿]/u);
      expect(uiText(k, "en"), k).not.toMatch(/help is coming|\bsent\b|delivered|safe route|real-?time/i);
    }
  });
});

describe("teamShort", () => {
  it("drops the '(simulated)' suffix; the screen adds its own SIMULATED label", () => {
    expect(teamShort("Rescue Unit Heron (simulated)")).toBe("Rescue Unit Heron");
    expect(teamShort("Rescue Unit Heron")).toBe("Rescue Unit Heron");
  });
});

describe("clockOffsetMs: ages use the gateway's clock, not the phone's (clock contract)", () => {
  it("is the server time minus the phone time; a phone 2 min slow still reads 'updated 20 s ago'", () => {
    const phone = NOW - 120_000;
    const off = clockOffsetMs(new Date(NOW).toISOString(), phone);
    expect(off).toBe(120_000);
    expect(teamLine({ ...base, state: "en_route", distance_m: 450, eta_min: 6, updated_at: ago(20) }, phone + off)!.age).toEqual({ key: "tv_updated_s", vars: { n: 20 }, stale: false });
  });
  it("no or unreadable server time: no correction", () => {
    expect(clockOffsetMs(undefined, NOW)).toBe(0);
    expect(clockOffsetMs("nonsense", NOW)).toBe(0);
  });
});

describe("canSignal", () => {
  it(`within ${SIGNAL_NEAR_M} m while en route, or once the team is on site`, () => {
    expect(canSignal({ ...base, state: "en_route", distance_m: SIGNAL_NEAR_M, eta_min: 2, updated_at: ago(1) })).toBe(true);
    expect(canSignal({ ...base, state: "en_route", distance_m: SIGNAL_NEAR_M + 1, eta_min: 2, updated_at: ago(1) })).toBe(false);
    expect(canSignal({ ...base, state: "en_route", distance_m: null, eta_min: null, updated_at: ago(1) })).toBe(false);
    expect(canSignal({ ...base, state: "on_site", distance_m: 400, eta_min: null, updated_at: ago(1) })).toBe(true);
    expect(canSignal({ ...base, state: "completed", distance_m: null, eta_min: null, team_position: null, updated_at: ago(1) })).toBe(false);
    expect(canSignal(null)).toBe(false);
  });
});

describe("walkPoints: the SIMULATED walk along the street graph", () => {
  const g = parseGraph(JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "__fixtures__/graph20.json"), "utf8")));
  const node = (id: number) => g.nodes.get(id)!;
  it("follows the streets from the start's nearest node to the destination's, in steps of about the given length", () => {
    const from = node(1), to = node(20);
    const pts = walkPoints(g, from, to, 40)!;
    expect(distanceM(pts[0].lat, pts[0].lon, from.lat, from.lon)).toBeLessThan(1);
    expect(distanceM(pts[pts.length - 1].lat, pts[pts.length - 1].lon, to.lat, to.lon)).toBeLessThan(1);
    for (let i = 1; i < pts.length; i++) expect(distanceM(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon)).toBeLessThanOrEqual(40.5);
    expect(pts.length).toBeGreaterThan(3);
  });
  it("no route (a point far from any street): no walk", () => {
    expect(walkPoints(g, { lat: 0, lon: 0 }, node(20), 40)).toBeNull();
  });
});
