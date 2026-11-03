import { describe, expect, it } from "vitest";
import { UI_KEYS, UI_PENDING_BANGLA, uiText } from "./strings";

// T04 UI text goes through strings.ts (CLAUDE.md: every survivor-facing string lives there).
// The Bangla for these labels is not yet approved copy, so those entries are English with the
// Bangla marked pending, and the list of pending keys is explicit so T12 can close it.

const BANNED = /\b(sent|delivered|help is coming|safe route|real-?time)\b/i;

describe("uiText", () => {
  it("every key has English text", () => {
    for (const k of UI_KEYS) expect(uiText(k, "en"), k).toBeTruthy();
  });

  it("Bangla falls back to English only for keys listed as pending, and says so", () => {
    for (const k of UI_KEYS) {
      const bn = uiText(k, "bn");
      expect(bn, k).not.toBeNull();
      if (UI_PENDING_BANGLA.includes(k)) {
        expect(bn, k).toBe(uiText(k, "en"));
      } else {
        expect(bn, k).not.toBe(uiText(k, "en"));
        expect(/[ঀ-৿]/.test(bn as string), `${k} should contain Bangla script`).toBe(true);
      }
    }
  });

  it("no English or Bangla label uses the banned wording (invariant 7)", () => {
    for (const k of UI_KEYS) {
      expect(uiText(k, "en"), k).not.toMatch(BANNED);
      expect(uiText(k, "bn"), k).not.toMatch(BANNED);
    }
  });

  it("the map labels exist (the SOS and Route buttons were removed, 3 Nov 2026)", () => {
    for (const k of ["nav_report", "nav_incidents", "nav_map", "low_accuracy", "no_fix", "manual_pin", "manual_pin_hint", "clear_pin"]) {
      expect(UI_KEYS).toContain(k);
    }
  });

  it("the low-accuracy banner takes the metres and says they are approximate", () => {
    const en = uiText("low_accuracy", "en", { m: 250 });
    expect(en).toContain("250");
    expect(en).toMatch(/±|about|approx/i);
  });

  it("an unknown key or language gives null, never a throw", () => {
    expect(uiText("nope" as never, "en")).toBeNull();
    expect(uiText("sos", "fr" as never)).toBeNull();
  });
});
