import { describe, expect, it } from "vitest";
import { validateReport } from "./validate";

// Expected behaviour is written from docs/MASTER-PLAN-v3.md section 4
// ("Report object" and "Gateway API contract"), not from the implementation.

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

function bad(over: Record<string, unknown>, base: Record<string, unknown> = SOS) {
  return validateReport({ ...base, ...over });
}

describe("validateReport: accepts good reports", () => {
  it("a minimal SOS", () => {
    expect(validateReport(SOS).ok).toBe(true);
  });

  it("an SOS with the optional fields", () => {
    const r = validateReport({ ...SOS, people: "2-5", situation: "trapped", note: "second floor" });
    expect(r.ok).toBe(true);
  });

  it("a hazard with hazard_type and edge_id", () => {
    expect(validateReport(HAZARD).ok).toBe(true);
  });

  it.each(["blocked", "flood", "fire"])("hazard_type %s", (hazard_type) => {
    expect(validateReport({ ...HAZARD, hazard_type }).ok).toBe(true);
  });

  it("an offset instead of Z in created_at", () => {
    expect(bad({ created_at: "2026-11-02T16:00:00+06:00" }).ok).toBe(true);
  });

  it("ignores unknown fields and does not copy them, including a client-supplied state", () => {
    const r = validateReport({ ...SOS, state: "confirmed", received_at: "x", extra: 1 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Object.keys(r.report)).not.toContain("state");
      expect(Object.keys(r.report)).not.toContain("received_at");
      expect(Object.keys(r.report)).not.toContain("extra");
    }
  });
});

describe("validateReport: rejects with a reason that names the field", () => {
  const cases: [string, Record<string, unknown>][] = [
    ["id", { id: "not-a-uuid" }],
    ["id", { id: "3F2B1C9E-5A7D-4E61-9B0A-2C8D4F6E1A01" }], // uppercase: would split one report in two
    ["id", { id: undefined }],
    ["device_id", { device_id: "nope" }],
    ["kind", { kind: "fire" }],
    ["kind", { kind: undefined }],
    ["created_at", { created_at: "2026-11-02T10:00:00" }], // no zone: read in the server's timezone
    ["created_at", { created_at: "yesterday" }],
    ["created_at", { created_at: "2026-13-45T25:61:00Z" }],
    ["created_at", { created_at: 1730541600000 }],
    ["lat", { lat: 91 }],
    ["lat", { lat: -91 }],
    ["lat", { lat: "23.7" }],
    ["lat", { lat: null }],
    ["lon", { lon: 181 }],
    ["lon", { lon: "90" }],
    ["accuracy_m", { accuracy_m: -1 }],
    ["accuracy_m", { accuracy_m: "12" }],
    ["location_source", { location_source: "wifi" }],
    ["people", { people: "3" }],
    ["situation", { situation: "bored" }],
    ["note", { note: 5 }],
    ["lang", { lang: "fr" }],
    ["app_version", { app_version: "" }],
    ["app_version", { app_version: 1 }],
  ];

  it.each(cases)("%s", (field, over) => {
    const r = bad(over);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain(field);
  });

  it("an SOS may not carry hazard_type or edge_id", () => {
    for (const over of [{ hazard_type: "blocked" }, { edge_id: "1-2-0" }]) {
      const r = bad(over);
      expect(r.ok).toBe(false);
    }
  });

  it("a hazard needs hazard_type and edge_id", () => {
    const noType = { ...HAZARD, hazard_type: undefined };
    const noEdge = { ...HAZARD, edge_id: undefined };
    const r1 = validateReport(noType);
    const r2 = validateReport(noEdge);
    expect(r1.ok).toBe(false);
    expect(r2.ok).toBe(false);
    if (!r1.ok) expect(r1.reason).toContain("hazard_type");
    if (!r2.ok) expect(r2.reason).toContain("edge_id");
  });

  it("a hazard with an empty edge_id", () => {
    expect(validateReport({ ...HAZARD, edge_id: "" }).ok).toBe(false);
  });
});

describe("validateReport: rejects things that are not a report", () => {
  it.each([null, undefined, 5, "text", true, [], [SOS]])("%j", (value) => {
    const r = validateReport(value);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
  });
});

describe("validateReport: note length is counted in Unicode code points", () => {
  it("140 Bangla characters pass, 141 fail", () => {
    expect(bad({ note: "ক".repeat(140) }).ok).toBe(true);
    expect(bad({ note: "ক".repeat(141) }).ok).toBe(false);
  });

  it("an emoji outside the BMP counts as one", () => {
    expect(bad({ note: "😀".repeat(140) }).ok).toBe(true);
    expect(bad({ note: "😀".repeat(141) }).ok).toBe(false);
  });
});
