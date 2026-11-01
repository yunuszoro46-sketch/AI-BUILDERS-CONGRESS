import { describe, expect, it } from "vitest";
import { IllegalTransitionError, transition, type Event, type State } from "./state";

// Expected behaviour, written by hand from docs/MASTER-PLAN-v3.md section 4 and
// the T02 decisions recorded in the header of state.ts. It is NOT derived from
// the implementation's table.
//
// States: saved, gateway, acknowledged, confirmed, cleared
// Events: gateway_receipt, acknowledge, confirm, clear

const LEGAL: [State, Event, State][] = [
  ["saved", "gateway_receipt", "gateway"],
  ["gateway", "acknowledge", "acknowledged"],
  ["gateway", "confirm", "confirmed"],
  ["gateway", "clear", "cleared"], // a verifier may dismiss an unconfirmed hazard (approved 2 Nov 2026)
  ["confirmed", "clear", "cleared"],
];

// A repeat is an event whose result is the state we are already in. It returns
// that same state (retries and two open tabs make this real).
const REPEATS: [State, Event][] = [
  ["gateway", "gateway_receipt"],
  ["acknowledged", "acknowledge"],
  ["confirmed", "confirm"],
  ["cleared", "clear"],
];

// Exactly the other 11 of the 20 combinations (5 legal + 4 repeats + 11 illegal). Listed by hand so each one is a
// named case and a typo in the implementation table cannot hide here.
const ILLEGAL: [State, Event, string][] = [
  ["saved", "acknowledge", "skips gateway"],
  ["saved", "confirm", "skips gateway"],
  ["saved", "clear", "skips gateway"],
  ["acknowledged", "gateway_receipt", "backwards"],
  ["acknowledged", "confirm", "cross-branch (SOS to hazard)"],
  ["acknowledged", "clear", "cross-branch (SOS to hazard)"],
  ["confirmed", "gateway_receipt", "backwards"],
  ["confirmed", "acknowledge", "cross-branch (hazard to SOS)"],
  ["cleared", "gateway_receipt", "backwards"],
  ["cleared", "acknowledge", "backwards and cross-branch"],
  ["cleared", "confirm", "backwards (a new report is a new row)"],
];

// Values TypeScript cannot check at runtime. Each one is tried as a state and as an event.
const BAD: unknown[] = [
  "bogus",
  "",
  "SAVED",
  undefined,
  null,
  42,
  {},
  [],
  "__proto__",
  "constructor",
  "toString",
  "hasOwnProperty",
];

const STATES: State[] = ["saved", "gateway", "acknowledged", "confirmed", "cleared"];
const EVENTS: Event[] = ["gateway_receipt", "acknowledge", "confirm", "clear"];

describe("transition: legal moves", () => {
  it.each(LEGAL)("%s + %s -> %s", (current, event, next) => {
    expect(transition(current, event)).toBe(next);
  });
});

describe("transition: repeated events return the same state", () => {
  it.each(REPEATS)("%s + %s -> %s", (current, event) => {
    expect(transition(current, event)).toBe(current);
  });
});

describe("transition: illegal moves throw", () => {
  it.each(ILLEGAL)("%s + %s throws (%s)", (current, event) => {
    expect(() => transition(current, event)).toThrow(IllegalTransitionError);
  });

  // TASKS.md T02 asks for at least 12 identifiable illegal cases. Letting `gateway + clear` through
  // leaves 11 illegal state/event pairs, so the 12 is now met only by also counting the unknown
  // state and unknown event rejections below. Say so here rather than relax the floor quietly.
  it("lists exactly 11 illegal pairs, and at least 12 illegal cases once unknown inputs are counted", () => {
    const UNKNOWN_INPUT_CASES = BAD.length * 2; // each value tried as a state and as an event
    expect(ILLEGAL.length).toBe(11);
    expect(ILLEGAL.length + UNKNOWN_INPUT_CASES).toBeGreaterThanOrEqual(12);
  });

  it("legal + repeats + illegal covers all 20 state/event pairs exactly once", () => {
    const seen = [
      ...LEGAL.map(([s, e]) => `${s}|${e}`),
      ...REPEATS.map(([s, e]) => `${s}|${e}`),
      ...ILLEGAL.map(([s, e]) => `${s}|${e}`),
    ];
    const all = STATES.flatMap((s) => EVENTS.map((e) => `${s}|${e}`));
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual([...all].sort());
  });

  it("the error says which move was refused", () => {
    try {
      transition("confirmed", "gateway_receipt");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(IllegalTransitionError);
      expect((err as IllegalTransitionError).current).toBe("confirmed");
      expect((err as IllegalTransitionError).event).toBe("gateway_receipt");
    }
  });
});

describe("transition: never moves backwards", () => {
  const ORDER: Record<State, number> = {
    saved: 0,
    gateway: 1,
    acknowledged: 2,
    confirmed: 2,
    cleared: 3,
  };
  it("no accepted move lowers the stage", () => {
    for (const s of STATES) {
      for (const e of EVENTS) {
        let next: State;
        try {
          next = transition(s, e);
        } catch {
          continue;
        }
        expect(ORDER[next]).toBeGreaterThanOrEqual(ORDER[s]);
      }
    }
  });
});

describe("transition: runtime rejection of values TypeScript cannot check", () => {
  it.each(BAD.map((v) => [String(v), v]))("unknown state %s throws", (_name, bad) => {
    expect(() => transition(bad as State, "confirm")).toThrow(IllegalTransitionError);
  });

  it.each(BAD.map((v) => [String(v), v]))("unknown event %s throws", (_name, bad) => {
    expect(() => transition("saved", bad as Event)).toThrow(IllegalTransitionError);
  });
});

describe("BOUNDARY LIMITATION: transition() does not enforce report-kind restrictions", () => {
  // The locked signature is transition(current, event). It receives no report kind,
  // so it cannot know whether the report is an SOS or a hazard. Each case below is
  // accepted ONLY because kind is not an input. None of them is evidence that the
  // event is valid for that kind of report.
  // The caller / API layer MUST validate report kind, authorisation and event
  // evidence BEFORE calling transition(). See plan section 4.

  it("takes exactly two arguments and no report kind", () => {
    expect(transition.length).toBe(2);
  });

  it("accepts confirm from gateway with no kind, so it would accept it for an SOS", () => {
    expect(transition("gateway", "confirm")).toBe("confirmed");
  });

  it("accepts acknowledge from gateway with no kind, so it would accept it for a hazard", () => {
    expect(transition("gateway", "acknowledge")).toBe("acknowledged");
  });

  it("accepts clear from gateway with no kind and no reason, so it would accept it for an SOS", () => {
    expect(transition("gateway", "clear")).toBe("cleared");
  });

  it("accepts clear from confirmed with no kind and no reason", () => {
    expect(transition("confirmed", "clear")).toBe("cleared");
  });

  it("accepts gateway_receipt with no evidence that a gateway receipt exists", () => {
    expect(transition("saved", "gateway_receipt")).toBe("gateway");
  });
});

describe("transition: purity", () => {
  it("returns the same answer on every call and has no side effects on inputs", () => {
    for (let i = 0; i < 3; i++) {
      expect(transition("saved", "gateway_receipt")).toBe("gateway");
    }
  });
});
