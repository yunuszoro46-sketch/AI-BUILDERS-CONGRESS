import { describe, expect, it } from "vitest";
import { distanceM } from "./areas";
import { buildGrid, cellStates, GRID_LEGEND_NO_REPORTS } from "./grid";

// S8 part 2, item 7: the 250 m report-coverage grid. Deterministic, no AI, never a people count: a cell only says
// whether reports came from there and whether a team has been on site there.

const BOX = { west: 90.385, south: 23.705, east: 90.414, north: 23.722 }; // Old Dhaka

describe("buildGrid: fixed 250 m cells over the area's box", () => {
  const g = buildGrid(BOX);
  it("covers the whole box with cells about 250 m on each side", () => {
    expect(g.cells.length).toBe(g.rows * g.cols);
    const c = g.cells[0];
    expect(distanceM(c.south, c.west, c.south, c.east)).toBeGreaterThan(245);
    expect(distanceM(c.south, c.west, c.south, c.east)).toBeLessThan(255);
    expect(distanceM(c.south, c.west, c.north, c.west)).toBeGreaterThan(245);
    expect(distanceM(c.south, c.west, c.north, c.west)).toBeLessThan(255);
    const last = g.cells[g.cells.length - 1];
    expect(last.north).toBeGreaterThanOrEqual(BOX.north);
    expect(last.east).toBeGreaterThanOrEqual(BOX.east);
    expect(g.cells[0]).toMatchObject({ id: "r0c0", south: BOX.south, west: BOX.west });
  });
  it("is the same every time", () => {
    const again = buildGrid(BOX);
    expect([again.rows, again.cols, again.cells]).toEqual([g.rows, g.cols, g.cells]);
  });
  it("finds the cell a point is in; outside the box is no cell", () => {
    expect(g.cellAt(23.70501, 90.38501)).toBe("r0c0");
    expect(g.cellAt(23.7, 90.39)).toBeNull();
  });
});

// Owner, 7 Nov: "field-assessed" only where a team submitted a field observation (a note on site or at completion) or a
// rescued count, with that time. A team that is only on site makes the cell "Reports · team on site", not assessed.
describe("cellStates: no reports, reports (perhaps with a team on site), or field-assessed", () => {
  const g = buildGrid(BOX);
  const p = (lat: number, lon: number) => ({ lat, lon });
  const none = { onSite: [], observed: [] };

  it("a cell with no report says so; that is never 'clear'", () => {
    const s = cellStates(g, [], none);
    expect(Object.values(s).every((c) => c.state === "none")).toBe(true);
    expect(GRID_LEGEND_NO_REPORTS).toBe("No reports does not mean no survivors.");
  });

  it("counts reports per cell and keeps the latest time; people counts are never used", () => {
    const s = cellStates(g, [
      { ...p(23.7051, 90.3851), received_at: "2026-11-07T10:00:00.000Z" },
      { ...p(23.7052, 90.3852), received_at: "2026-11-07T10:05:00.000Z" },
    ], none);
    expect(s.r0c0).toEqual({ state: "reports", reports: 2, latest: "2026-11-07T10:05:00.000Z", teamOnSiteAt: null });
    expect(JSON.stringify(s)).not.toMatch(/people|survivor|population/);
  });

  it("a team only on site is not an assessment: the cell stays 'reports', with the team on site and since when", () => {
    const s = cellStates(g, [{ ...p(23.7051, 90.3851), received_at: "2026-11-07T10:00:00.000Z" }], { onSite: [{ ...p(23.7053, 90.3853), at: "2026-11-07T10:20:00.000Z" }], observed: [] });
    expect(s.r0c0).toEqual({ state: "reports", reports: 1, latest: "2026-11-07T10:00:00.000Z", teamOnSiteAt: "2026-11-07T10:20:00.000Z" });
  });

  it("is field-assessed only where a team submitted an observation or a rescued count, with the latest such time", () => {
    const s = cellStates(g, [{ ...p(23.7051, 90.3851), received_at: "2026-11-07T10:00:00.000Z" }], {
      onSite: [{ ...p(23.7053, 90.3853), at: "2026-11-07T10:20:00.000Z" }],
      observed: [{ ...p(23.7053, 90.3853), at: "2026-11-07T10:31:00.000Z" }, { ...p(23.7052, 90.3852), at: "2026-11-07T10:25:00.000Z" }],
    });
    expect(s.r0c0).toEqual({ state: "field", reports: 1, latest: "2026-11-07T10:00:00.000Z", at: "2026-11-07T10:31:00.000Z" });
  });

  it("points outside the box are left out, not pushed into an edge cell", () => {
    const s = cellStates(g, [{ ...p(23.6, 90.3), received_at: "2026-11-07T10:00:00.000Z" }], { onSite: [{ ...p(23.6, 90.3), at: "2026-11-07T10:00:00.000Z" }], observed: [{ ...p(23.6, 90.3), at: "2026-11-07T10:00:00.000Z" }] });
    expect(Object.values(s).every((c) => c.state === "none")).toBe(true);
  });
});

describe("gridFeatures: what the map draws", () => {
  it("says each state in words and Dhaka time, so colour is never the only signal", async () => {
    const { gridFeatures } = await import("./grid");
    const g = buildGrid(BOX);
    const f = gridFeatures(g, cellStates(g, [
      { lat: 23.7051, lon: 90.3851, received_at: "2026-11-07T08:05:00.000Z" },
      { lat: 23.7075, lon: 90.3851, received_at: "2026-11-07T08:06:00.000Z" },
      { lat: 23.7100, lon: 90.3851, received_at: "2026-11-07T08:07:00.000Z" },
    ], { onSite: [{ lat: 23.7075, lon: 90.3851, at: "2026-11-07T08:20:00.000Z" }], observed: [{ lat: 23.7100, lon: 90.3851, at: "2026-11-07T08:30:00.000Z" }] }));
    const labels = f.features.map((x) => x.properties).filter((x) => x.label !== "").map((x) => [x.state, x.label]);
    expect(labels).toEqual([["reports", "1 · 14:05"], ["reports", "1 · 14:06 · team on site"], ["field", "assessed 14:30"]]);
  });
});
