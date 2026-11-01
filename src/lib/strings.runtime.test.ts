import { describe, expect, it } from "vitest";
import { chipText } from "./strings";

// F-10: chipText gets values from storage and the network at runtime, so TypeScript cannot vouch for them.

describe("chipText with values TypeScript cannot check", () => {
  it.each(["fr", "", "EN", "bn ", undefined, null, 5, {}])("unknown lang %j gives null, never a throw or another language", (lang) => {
    expect(chipText("saved", lang as never)).toBeNull();
  });

  it.each(["sent", "", "SAVED", "__proto__", "constructor", "toString", undefined, null, 5, {}])(
    "unknown state %j gives null",
    (state) => {
      expect(chipText(state as never, "en")).toBeNull();
      expect(chipText(state as never, "bn")).toBeNull();
    },
  );

  it("known values still work", () => {
    expect(chipText("saved", "en")).toBe("Saved on this phone. Waiting for connection.");
  });
});
