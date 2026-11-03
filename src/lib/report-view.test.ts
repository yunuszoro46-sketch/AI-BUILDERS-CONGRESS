import { describe, expect, it } from "vitest";
import { aiView, boundsCentre, detectLang } from "./report-view";

// AI-4: small pure helpers behind /report. No I/O.

describe("detectLang (the report's lang field is filled from the text; no dropdown)", () => {
  it("any Bangla letter makes it bn, so mixed Bangla-English text is bn", () => {
    expect(detectLang("ধানমন্ডিতে বিল্ডিং কাঁপছে")).toBe("bn");
    expect(detectLang("ভাই আগুন লাগছে কিনা জানি না but smoke coming from the building")).toBe("bn");
  });
  it("English, numbers or nothing is en", () => {
    expect(detectLang("Road blocked near Mirpur, maybe people trapped")).toBe("en");
    expect(detectLang("")).toBe("en");
    expect(detectLang("3 2 1")).toBe("en");
  });
  it("Bangla digits alone count as Bangla", () => {
    expect(detectLang("৩")).toBe("bn");
  });
});

describe("aiView (what /report says about the assessment)", () => {
  it("maps the server's status to a screen state; unclassified is its own state", () => {
    expect(aiView("pending", undefined)).toBe("pending");
    expect(aiView("ok", "fire")).toBe("ok");
    expect(aiView("ok", "unclassified")).toBe("unclassified");
    expect(aiView("unavailable", "unclassified")).toBe("unavailable");
  });
  it("anything unknown or missing is pending, never a result", () => {
    expect(aiView(undefined, undefined)).toBe("pending");
    expect(aiView("weird", "fire")).toBe("pending");
  });
});

describe("boundsCentre (the keyboard way to place the pin)", () => {
  it("the middle of the visible map", () => {
    expect(boundsCentre({ west: 90.36, south: 23.76, east: 90.38, north: 23.78 })).toEqual({ lat: 23.77, lon: 90.37 });
  });
  it("null without bounds", () => {
    expect(boundsCentre(null)).toBeNull();
  });
});
