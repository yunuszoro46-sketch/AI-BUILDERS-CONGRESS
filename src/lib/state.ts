// The only place a report's state may change. LOCKED: edit only with explicit approval.
//
// A branched lifecycle, not a linear delivery ledger (plan section 4, "State machine contract"):
//   SOS:    saved -> gateway -> acknowledged
//   hazard: saved -> gateway -> confirmed -> cleared
//   hazard dismissed without confirmation: saved -> gateway -> cleared
//     (`clear` from `gateway` added 2 Nov 2026 with the team lead's approval; no other transition changed)
// `acknowledged` and `cleared` are terminal only within this MVP contract.
//
// States:
//   saved         written only by the Save action, never by transition()
//   gateway       the gateway returned a receipt (gateway state `received`)
//   acknowledged  SOS seen by a verifier
//   confirmed     hazard confirmed by a verifier
//   cleared       hazard marked cleared by a verifier, with a reason; says nothing about the area
//
// Events:
//   gateway_receipt  a validated gateway response, matched to the submitted report
//   acknowledge      verifier, SOS
//   confirm          verifier, hazard
//   clear            verifier, hazard, needs a reason (checked by the caller); from gateway or confirmed
//
// Rules:
//   - Forward only. Backwards, skipped and cross-branch moves throw.
//   - Repeating the event that produced the current state returns that state
//     (retries and two open tabs). An event for an earlier stage throws.
//   - A network failure is not an event. The caller simply does not call transition().
//   - Pure: no clock, storage, network or framework.
//   - Catch IllegalTransitionError: duplicate or out-of-order responses must never roll state
//     back or crash the caller.
//   - Stores nothing and keeps no history. Changing state does not authorize deleting receipt
//     evidence; persistent receipt and event history are outside T02.
//
// Boundary: transition() checks lifecycle legality only. It does not authenticate anyone, prove
// a receipt is genuine, or know the report kind. The caller / API layer MUST, before calling it:
//   - validate the report kind (acknowledge is for sos; confirm and clear are for hazard);
//   - validate authorisation. A PIN value supplied by a client is not proof of it;
//   - validate the event evidence. A response with node === "gateway" alone is not sufficient
//     proof of receipt: validate the response and match its receipt to the submitted report.

export type State = "saved" | "gateway" | "acknowledged" | "confirmed" | "cleared";
export type Event = "gateway_receipt" | "acknowledge" | "confirm" | "clear";

export class IllegalTransitionError extends Error {
  constructor(
    readonly current: unknown,
    readonly event: unknown,
  ) {
    super(`Illegal transition: ${String(current)} + ${String(event)}`);
    this.name = "IllegalTransitionError";
  }
}

// event -> { from: the states it moves out of, to: the state it produces }
const MOVES: Record<Event, { from: readonly State[]; to: State }> = {
  gateway_receipt: { from: ["saved"], to: "gateway" },
  acknowledge: { from: ["gateway"], to: "acknowledged" },
  confirm: { from: ["gateway"], to: "confirmed" },
  clear: { from: ["gateway", "confirmed"], to: "cleared" },
};

const STATES: readonly State[] = ["saved", "gateway", "acknowledged", "confirmed", "cleared"];

function isState(v: unknown): v is State {
  return typeof v === "string" && (STATES as readonly string[]).includes(v);
}

function isEvent(v: unknown): v is Event {
  return typeof v === "string" && Object.hasOwn(MOVES, v);
}

export function transition(current: State, event: Event): State {
  if (!isState(current) || !isEvent(event)) throw new IllegalTransitionError(current, event);
  const move = MOVES[event];
  if (move.from.includes(current)) return move.to;
  if (current === move.to) return current;
  throw new IllegalTransitionError(current, event);
}
