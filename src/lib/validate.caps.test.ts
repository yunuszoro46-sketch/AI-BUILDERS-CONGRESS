import { describe, expect, it } from "vitest";
import { validateReport } from "./validate";

// F-7: bounds on every field. Written against plan section 4, "Gateway API contract".

const SOS = {
  id: "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a01",
  kind: "sos",
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10",
  created_at: "2026-11-02T10:00:00.000Z",
  lat: 23.7465,
  lon: 90.376,
  accuracy_m: 12,
  location_source: "gnss",
  lang: "bn",
  app_version: "0.1.0",
};
const HAZARD = { ...SOS, kind: "hazard", hazard_type: "blocked", edge_id: "100-200-0" };

const reason = (r: ReturnType<typeof validateReport>) => (r.ok ? "" : r.reason);

// R12 replaced "any string of 1 to 64 characters" with the min-max-key shape. 64 characters stays as an upper
// bound, and the longest id the shape allows (15 + 15 digit node ids, 3 digit key) is accepted.
describe("edge_id is a min-max-key id, at most 64 characters", () => {
  it("the longest shape-valid id is fine", () => {
    const longest = `${"1".repeat(14)}0-${"9".repeat(15)}-999`;
    expect(validateReport({ ...HAZARD, edge_id: longest }).ok).toBe(true);
  });
  it("65 characters is refused and the reason names edge_id", () => {
    const r = validateReport({ ...HAZARD, edge_id: "1".repeat(65) });
    expect(r.ok).toBe(false);
    expect(reason(r)).toContain("edge_id");
  });
  it("a 64-character free-text id, valid before R12, is now refused", () => {
    expect(validateReport({ ...HAZARD, edge_id: "e".repeat(64) }).ok).toBe(false);
  });
});

describe("app_version is 1 to 32 characters", () => {
  it("32 is fine", () => expect(validateReport({ ...SOS, app_version: "v".repeat(32) }).ok).toBe(true));
  it("33 is refused and the reason names app_version", () => {
    const r = validateReport({ ...SOS, app_version: "v".repeat(33) });
    expect(r.ok).toBe(false);
    expect(reason(r)).toContain("app_version");
  });
});

describe("accuracy_m is 0 to 100000", () => {
  it.each([0, 0.5, 100000])("%s is fine", (accuracy_m) => expect(validateReport({ ...SOS, accuracy_m }).ok).toBe(true));
  it.each([100000.1, 1e9, Number.MAX_VALUE])("%s is refused", (accuracy_m) => {
    const r = validateReport({ ...SOS, accuracy_m });
    expect(r.ok).toBe(false);
    expect(reason(r)).toContain("accuracy_m");
  });
});

describe("created_at must fall between 2020-01-01 and 2099-12-31", () => {
  it.each(["2020-01-01T00:00:00Z", "2026-11-02T10:00:00Z", "2099-12-31T23:59:59Z", "2020-01-01T06:00:00+06:00"])(
    "%s is fine",
    (created_at) => expect(validateReport({ ...SOS, created_at }).ok).toBe(true),
  );

  it.each([
    "1970-01-01T00:00:00Z", // a phone whose clock was reset
    "2000-01-01T00:00:00Z",
    "2019-12-31T23:59:59Z",
    "2100-01-01T00:00:00Z",
    "9999-12-31T23:59:59Z",
  ])("%s is refused and the reason names created_at", (created_at) => {
    const r = validateReport({ ...SOS, created_at });
    expect(r.ok).toBe(false);
    expect(reason(r)).toContain("created_at");
  });
});
