import { describe, expect, it } from "vitest";
import { CHIP_STATES, chipText, UI_KEYS, uiText } from "./strings";

// Exact chip text from docs/MASTER-PLAN-v3.md section 4 ("State machine contract").
// The Bangla text is the initial approved product copy; independent Bangla usability
// review is still pending. Do not paraphrase either language.
const EN = {
  saved: "Saved on this phone. Waiting for connection.",
  gateway: "Received by ward gateway at HH:MM.",
  acknowledged: "A responder has seen this.",
  confirmed: "Confirmed by a verifier.",
  cleared: "Marked cleared by a verifier. Area safety is not guaranteed.",
} as const;

const BN = {
  saved: "এই ফোনে সংরক্ষিত আছে। সংযোগের অপেক্ষায়।",
  gateway: "HH:MM-এ ওয়ার্ড গেটওয়ে রিপোর্টটি পেয়েছে।",
  acknowledged: "একজন উদ্ধারকর্মী এই রিপোর্টটি দেখেছেন।",
  confirmed: "একজন যাচাইকারী বিপদের রিপোর্টটি নিশ্চিত করেছেন।",
  cleared: "একজন যাচাইকারী বিপদ কেটে গেছে বলে চিহ্নিত করেছেন। এলাকাটি নিরাপদ—এমন নিশ্চয়তা নেই।",
} as const;

type Key = keyof typeof EN;
const NON_GATEWAY: Key[] = ["saved", "acknowledged", "confirmed", "cleared"];

// 2026-11-01T09:07:00Z is 15:07 in Asia/Dhaka (UTC+6, no daylight saving).
const RECEIPT = "2026-11-01T09:07:00.000Z";

describe("chip states", () => {
  it("are exactly the five lifecycle states, in order", () => {
    expect([...CHIP_STATES]).toEqual(["saved", "gateway", "acknowledged", "confirmed", "cleared"]);
  });
});

describe.each([
  ["en", EN],
  ["bn", BN],
] as const)("chip text, %s", (lang, expected) => {
  it.each(NON_GATEWAY)("%s is exact", (state) => {
    expect(chipText(state, lang)).toBe(expected[state]);
  });

  it("gateway chip shows the receipt time in Asia/Dhaka, not the current time", () => {
    expect(chipText("gateway", lang, RECEIPT)).toBe(expected.gateway.replace("HH:MM", "15:07"));
  });

  it("gateway chip is the same for the same receipt on every call", () => {
    expect(chipText("gateway", lang, RECEIPT)).toBe(chipText("gateway", lang, RECEIPT));
  });

  it("a receipt time given to a non-gateway chip changes nothing", () => {
    for (const state of NON_GATEWAY) {
      expect(chipText(state, lang, RECEIPT)).toBe(expected[state]);
    }
  });

  it("gateway chip with no receipt time is null, never a made-up time or the HH:MM placeholder", () => {
    expect(chipText("gateway", lang)).toBeNull();
  });

  it.each([
    ["empty string", ""],
    ["not a date", "yesterday"],
    ["date without a UTC marker or offset", "2026-11-01T09:07:00"],
    ["impossible date", "2026-13-45T25:61:00Z"],
  ])("gateway chip with an invalid receipt time (%s) is null", (_name, bad) => {
    expect(chipText("gateway", lang, bad)).toBeNull();
  });
});

describe("gateway time formatting", () => {
  it("uses a numeric offset correctly", () => {
    expect(chipText("gateway", "en", "2026-11-01T15:07:00+06:00")).toBe(
      "Received by ward gateway at 15:07.",
    );
  });

  it("pads minutes and hours, and rolls past midnight into the Dhaka day", () => {
    expect(chipText("gateway", "en", "2026-11-01T18:05:00Z")).toBe(
      "Received by ward gateway at 00:05.",
    );
    expect(chipText("gateway", "en", "2026-11-01T00:03:00Z")).toBe(
      "Received by ward gateway at 06:03.",
    );
  });
});

describe("chip wording", () => {
  it("English chips never use the banned wording (invariant 7)", () => {
    const banned = /\b(sent|delivered|help is coming|safe route|real-time)\b/i;
    for (const state of CHIP_STATES) {
      expect(chipText(state, "en", RECEIPT)).not.toMatch(banned);
    }
  });

  it("the cleared chip says it does not guarantee area safety", () => {
    expect(chipText("cleared", "en")).toContain("Area safety is not guaranteed.");
  });

  it("every chip exists in both languages and the languages differ", () => {
    for (const state of CHIP_STATES) {
      const en = chipText(state, "en", RECEIPT);
      const bn = chipText(state, "bn", RECEIPT);
      expect(en).not.toBeNull();
      expect(bn).not.toBeNull();
      expect(bn).not.toBe(en);
    }
  });
});

describe("UI labels", () => {
  it("no UI label uses the banned wording or claims safety, rescue or certainty (invariant 7)", () => {
    const banned = /\b(sent|delivered|help is coming|safe route|real-time)\b/i;
    for (const key of UI_KEYS) {
      for (const lang of ["en", "bn"] as const) expect(uiText(key, lang) ?? "").not.toMatch(banned);
    }
  });

  it("the labels the current screens use exist, and the SOS button label is gone", () => {
    // S3: the old workspace's labels (nav, AI badge, priority words) were removed with it.
    for (const key of ["report_submit", "cs_saved", "cs_received", "rp_999_title", "op_title", "lg_title"]) {
      expect(uiText(key, "en")).toBeTruthy();
    }
    expect(uiText("sos", "en")).toBeNull();
  });
});
