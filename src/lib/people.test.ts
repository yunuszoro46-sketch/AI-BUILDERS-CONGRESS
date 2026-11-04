import { describe, expect, it } from "vitest";
import { conditionOf, peopleView, rangeLabel, rangeOf, rangesOverlap, suggestedPriority, type PeopleSource } from "./people";

// S4 (SPEC §9, Product Direction v2 §3): people counts stay separated by source, are never added or subtracted,
// conflicting reports are flagged, and an official count is one a coordinator verified. Pure functions, no I/O.

const rep = (id: string, people: string | null, situation: string | null, at = "2026-11-05T10:00:00Z"): PeopleSource => ({
  kind: "report", sourceId: id, condition: conditionOf(situation), ...rangeOf(people), at,
});

describe("from a report", () => {
  it("the people bucket becomes a range; none is unknown", () => {
    expect(rangeOf("1")).toEqual({ min: 1, max: 1 });
    expect(rangeOf("2-5")).toEqual({ min: 2, max: 5 });
    expect(rangeOf("6+")).toEqual({ min: 6, max: null });
    expect(rangeOf(null)).toEqual({ min: null, max: null });
    expect(rangeOf("weird")).toEqual({ min: null, max: null });
  });
  it("the situation becomes a condition", () => {
    expect(conditionOf("trapped")).toBe("possibly_trapped");
    expect(conditionOf("injured")).toBe("injured");
    expect(conditionOf("medical")).toBe("injured");
    for (const s of ["fire", "other", "unknown", null]) expect(conditionOf(s)).toBe("needs_help");
  });
});

describe("labels", () => {
  it("a range is printed as given, never as a total", () => {
    expect(rangeLabel(1, 1)).toBe("1");
    expect(rangeLabel(2, 5)).toBe("2–5");
    expect(rangeLabel(6, null)).toBe("6 or more");
    expect(rangeLabel(null, null)).toBe("unknown");
  });
});

describe("conflicts", () => {
  it("ranges that cannot both be true conflict; unknown never conflicts", () => {
    expect(rangesOverlap({ min: 2, max: 5 }, { min: 1, max: 1 })).toBe(false);
    expect(rangesOverlap({ min: 2, max: 5 }, { min: 5, max: 5 })).toBe(true);
    expect(rangesOverlap({ min: 6, max: null }, { min: 2, max: 5 })).toBe(false);
    expect(rangesOverlap({ min: 6, max: null }, { min: 9, max: 9 })).toBe(true);
    expect(rangesOverlap({ min: null, max: null }, { min: 1, max: 1 })).toBe(true);
  });
});

describe("peopleView", () => {
  it("keeps every source side by side and flags the conflict (the S4 demo line)", () => {
    const v = peopleView([rep("r1", "2-5", "trapped"), rep("r2", "1", "trapped", "2026-11-05T10:05:00Z")], []);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ condition: "possibly_trapped", conflict: true, verified: null });
    expect(v[0].sources.map((s) => [s.sourceId, rangeLabel(s.min, s.max)])).toEqual([["r1", "2–5"], ["r2", "1"]]);
  });

  it("never produces a sum or a difference of sources", () => {
    const v = peopleView([rep("r1", "2-5", "trapped"), rep("r2", "1", "trapped"), rep("r3", "6+", "trapped")], []);
    const text = JSON.stringify(v);
    // 2-5 + 1 + 6+ would be 9 or more; 2-5 + 1 would be 3-6; any of those would be invented numbers
    expect(text).not.toMatch(/"total"|"sum"|"min":3|"min":9|"max":6\b|"max":11/);
    expect(v[0].sources).toHaveLength(3);
  });

  it("overlapping reports are not a conflict; different conditions are listed separately", () => {
    const v = peopleView([rep("r1", "2-5", "trapped"), rep("r2", "2-5", "trapped"), rep("r3", "1", "injured")], []);
    expect(v.map((c) => [c.condition, c.conflict])).toEqual([["possibly_trapped", false], ["injured", false]]);
  });

  it("a coordinator's verified count is shown as verified, the latest one wins, and reports stay visible beside it", () => {
    const verified = [
      { condition: "possibly_trapped" as const, min: 3, max: 3, username: "coord.amina", organisation: "Org (simulated)", at: "2026-11-05T10:10:00Z", note: "Count from the neighbour" },
      { condition: "possibly_trapped" as const, min: 2, max: 2, username: "coord.amina", organisation: "Org (simulated)", at: "2026-11-05T10:20:00Z", note: "Corrected on a second call" },
    ];
    const v = peopleView([rep("r1", "2-5", "trapped"), rep("r2", "1", "trapped")], verified);
    expect(v[0].verified).toMatchObject({ min: 2, max: 2, username: "coord.amina" });
    expect(v[0].sources).toHaveLength(2);
    expect(v[0].conflict).toBe(true); // the reports still disagree; verifying does not rewrite them
  });

  it("a condition known only from a verified count still appears", () => {
    const v = peopleView([], [{ condition: "injured", min: 1, max: 1, username: "c", organisation: "o", at: "2026-11-05T10:00:00Z", note: null }]);
    expect(v).toEqual([expect.objectContaining({ condition: "injured", sources: [], conflict: false })]);
  });
});

describe("suggestedPriority (AI, advisory)", () => {
  it("the most urgent AI priority among the incident's reports; a conflict keeps the more urgent one", () => {
    expect(suggestedPriority(["low", "urgent", "medium"])).toBe("urgent");
    expect(suggestedPriority(["high", null, "unknown"])).toBe("high");
  });
  it("no usable AI priority is null, never a guess", () => {
    expect(suggestedPriority([])).toBeNull();
    expect(suggestedPriority([null, "unknown"])).toBeNull();
  });
});
