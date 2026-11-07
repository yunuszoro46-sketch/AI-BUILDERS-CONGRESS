import { describe, expect, it } from "vitest";
import { boundsCentre, citizenStatus, detectLang, reportStep } from "./report-view";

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


describe("boundsCentre (the keyboard way to place the pin)", () => {
  it("the middle of the visible map", () => {
    expect(boundsCentre({ west: 90.36, south: 23.76, east: 90.38, north: 23.78 })).toEqual({ lat: 23.77, lon: 90.37 });
  });
  it("null without bounds", () => {
    expect(boundsCentre(null)).toBeNull();
  });
});

// S7 (SPEC §5, ADR 0003, N4): what the citizen's screen says about one report, from the phone's own stored copy. A report
// still on the phone is never shown as received; "received" needs the gateway's receipt time; only a coordinator's
// acknowledgement says a person has seen it. No time is ever invented.
describe("citizenStatus (the display mapping)", () => {
  const RECEIVED = "2026-11-03T10:00:05.000Z"; // 16:00 in Dhaka
  const saved = { state: "saved", received_at: null, rejection: null };

  it("saved on this phone: says so, and never 'received', even while a send is under way", () => {
    expect(citizenStatus(saved, false)).toEqual({ key: "cs_saved", time: null, reason: null });
    expect(citizenStatus(saved, true)).toEqual({ key: "cs_sending", time: null, reason: null });
  });
  it("received: only with the server's receipt, at the receipt's time in Dhaka", () => {
    expect(citizenStatus({ state: "gateway", received_at: RECEIVED }, false)).toEqual({ key: "cs_received", time: "16:00", reason: null });
    expect(citizenStatus({ state: "gateway", received_at: RECEIVED }, true).key).toBe("cs_received"); // a status check is not a send
  });
  it("acknowledged: a coordinator has seen it; no time is invented", () => {
    expect(citizenStatus({ state: "acknowledged", received_at: RECEIVED }, false)).toEqual({ key: "cs_acknowledged", time: null, reason: null });
  });
  it("refused by the server: still on the phone, with the server's reason, and it can be tried again", () => {
    expect(citizenStatus({ ...saved, rejection: { reason: "lat: out of range", error: "invalid_report" } }, false)).toEqual({ key: "cs_refused", time: null, reason: "lat: out of range" });
    expect(citizenStatus({ ...saved, rejection: { reason: null, error: "invalid_report" } }, false).reason).toBe("invalid_report");
  });
  it("anything odd is shown as still on the phone, never as further along", () => {
    expect(citizenStatus({ state: "gateway", received_at: null }, false).key).toBe("cs_saved");
    expect(citizenStatus({ state: "gateway", received_at: "yesterday" }, false).key).toBe("cs_saved");
    expect(citizenStatus({ state: "teleported", received_at: RECEIVED }, false).key).toBe("cs_saved");
  });
});

// UI pass (owner, 7 Nov): the three-step line on each report. A step is reached only when its status is (N4).
describe("reportStep: how far a report has got", () => {
  it("saved or sending: step 0; received: 1; seen by a coordinator: 2; refused: still step 0, marked as a problem", () => {
    expect(reportStep("cs_saved")).toEqual({ at: 0, problem: false });
    expect(reportStep("cs_sending")).toEqual({ at: 0, problem: false });
    expect(reportStep("cs_received")).toEqual({ at: 1, problem: false });
    expect(reportStep("cs_acknowledged")).toEqual({ at: 2, problem: false });
    expect(reportStep("cs_refused")).toEqual({ at: 0, problem: true });
  });
});
