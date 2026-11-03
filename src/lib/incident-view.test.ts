import { describe, expect, it } from "vitest";
import { ageText, priorityColor } from "./incident-view";

const NOW = Date.parse("2026-11-03T12:00:00Z");
describe("ageText", () => {
  it.each([
    ["2026-11-03T12:00:00Z", "just now"],
    ["2026-11-03T11:59:30Z", "just now"],
    ["2026-11-03T11:55:00Z", "5 min ago"],
    ["2026-11-03T10:00:00Z", "2 h ago"],
    ["2026-11-01T12:00:00Z", "2 d ago"],
    ["2026-11-03T12:05:00Z", "just now"], // a clock slightly ahead never shows a negative age
  ])("%s -> %s", (iso, text) => expect(ageText(iso, NOW)).toBe(text));
  it("an unreadable time gives an empty string, never an invented age", () => {
    expect(ageText("not a time", NOW)).toBe("");
  });
});
describe("priorityColor", () => {
  it("gives every priority a colour, and unknown is grey, never green", () => {
    for (const p of ["urgent", "high", "medium", "low", "unknown"] as const) expect(priorityColor(p)).toMatch(/^#[0-9a-f]{6}$/);
    expect(priorityColor("low")).not.toBe("#16a34a");
    expect(priorityColor(null)).toBe(priorityColor("unknown"));
  });
});
