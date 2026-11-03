import type Database from "better-sqlite3";
import { CITIZEN, SYSTEM } from "./access";
import { openIncidentForReport, recordReportEvent } from "./incidents";
import { IllegalTransitionError, transition, type Event, type State } from "./state";
import type { Report } from "./validate";

// Gateway-side queries and the verify logic behind /api/*. Routes stay thin; this is what tests
// exercise through them. Wire state words are received / acknowledged / confirmed / cleared.

export type WireState = "received" | "acknowledged" | "confirmed" | "cleared";
type Kind = "sos" | "hazard";

// ---- POST /api/report ---------------------------------------------------------------------

// The stored receipt for a report id, or null. A repeat POST gets this back without being re-validated
// against anything that may have changed since (for example the ward graph).
export function findReceipt(db: Database.Database, id: string): string | null {
  const row = db.prepare("select receipt from reports where id = ?").get(id) as { receipt: string } | undefined;
  return row ? row.receipt : null;
}

// Inserts once. A repeat id returns the stored receipt text unchanged, whatever the new body says.
export function saveReport(db: Database.Database, r: Report): string {
  const run = db.transaction((): string => {
    const existing = db.prepare("select receipt from reports where id = ?").get(r.id) as { receipt: string } | undefined;
    if (existing) return existing.receipt;

    const received_at = new Date().toISOString();
    const receipt = JSON.stringify({ node: "gateway", id: r.id, state: "received", received_at });
    db.prepare(
      `insert into reports (id, kind, device_id, created_at, lat, lon, accuracy_m, location_source,
         people, situation, hazard_type, edge_id, note, name, blood_group, age, lang, app_version, state, received_at, receipt)
       values (@id, @kind, @device_id, @created_at, @lat, @lon, @accuracy_m, @location_source,
         @people, @situation, @hazard_type, @edge_id, @note, @name, @blood_group, @age, @lang, @app_version, 'received', @received_at, @receipt)`,
    ).run({
      ...r,
      people: r.people ?? null,
      situation: r.situation ?? null,
      hazard_type: r.hazard_type ?? null,
      edge_id: r.edge_id ?? null,
      note: r.note ?? null,
      name: r.name ?? null,
      blood_group: r.blood_group ?? null,
      age: r.age ?? null,
      received_at,
      receipt,
    });
    insertEvent(db, r.id, "gateway_receipt", null, "received", received_at, null);
    // Same transaction: the report's own history starts, and it opens its own incident (S2, ADR 0001).
    recordReportEvent(db, CITIZEN, r.id, "report_received", null, received_at);
    openIncidentForReport(db, SYSTEM, r.id, received_at);
    return receipt;
  });
  return run.immediate();
}

// Appends one row to the event log. Always called inside the transaction that makes the change,
// so a failure here rolls the change back.
function insertEvent(
  db: Database.Database,
  reportId: string,
  event: "gateway_receipt" | "acknowledge" | "confirm" | "clear" | "locate",
  from: WireState | null,
  to: WireState,
  at: string,
  reason: string | null,
): void {
  db.prepare("insert into report_events (report_id, event, from_state, to_state, at, reason) values (?, ?, ?, ?, ?, ?)").run(
    reportId,
    event,
    from,
    to,
    at,
    reason,
  );
}

// ---- GET /api/status/:id ------------------------------------------------------------------

export function getStatus(db: Database.Database, id: string) {
  const row = db.prepare("select id, kind, state, received_at, locate_requested_at from reports where id = ?").get(id) as
    | { id: string; kind: Kind; state: WireState; received_at: string; locate_requested_at: string | null }
    | undefined;
  return row
    ? { node: "gateway" as const, id: row.id, kind: row.kind, state: row.state, received_at: row.received_at, locate_requested_at: row.locate_requested_at }
    : null;
}

// ---- GET /api/hazards ---------------------------------------------------------------------

export type HazardRow = {
  edge_id: string;
  hazard_type: string;
  state: "received" | "confirmed";
  received_at: string;
  report_count: number;
};

// One row per edge. Strongest state wins (confirmed beats received); cleared reports are left out.
export function listHazards(db: Database.Database): HazardRow[] {
  const rows = db
    .prepare(
      `select edge_id, hazard_type, state, received_at from reports
       where kind = 'hazard' and state in ('received', 'confirmed')
       order by received_at asc, rowid asc`,
    )
    .all() as { edge_id: string; hazard_type: string; state: "received" | "confirmed"; received_at: string }[];

  const byEdge = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byEdge.get(row.edge_id);
    if (list) list.push(row);
    else byEdge.set(row.edge_id, [row]);
  }

  const out: HazardRow[] = [];
  for (const [edge_id, list] of byEdge) {
    const state = list.some((x) => x.state === "confirmed") ? "confirmed" : "received";
    const atState = list.filter((x) => x.state === state); // already oldest first
    out.push({
      edge_id,
      hazard_type: atState[atState.length - 1].hazard_type, // newest report at the strongest state
      state,
      received_at: atState[0].received_at, // earliest, so the age shown is how long it has been known
      report_count: list.length,
    });
  }
  return out.sort((a, b) => (a.edge_id < b.edge_id ? -1 : a.edge_id > b.edge_id ? 1 : 0));
}

// ---- GET /api/reports ---------------------------------------------------------------------

export function listReports(db: Database.Database) {
  return db
    .prepare(
      `select id, kind, created_at, lat, lon, accuracy_m, location_source, people, situation,
         hazard_type, edge_id, note, name, blood_group, age, lang, app_version, state, received_at, state_changed_at, cleared_reason, locate_requested_at
       from reports order by received_at desc, rowid desc`,
    )
    .all();
}

// ---- POST /api/verify/:id -----------------------------------------------------------------

export const VERIFY_STATES = ["acknowledged", "confirmed", "cleared"] as const;
export type VerifyState = (typeof VERIFY_STATES)[number];

const EVENT_FOR: Record<VerifyState, Event> = { acknowledged: "acknowledge", confirmed: "confirm", cleared: "clear" };
const KIND_FOR: Record<VerifyState, Kind> = { acknowledged: "sos", confirmed: "hazard", cleared: "hazard" };

export type VerifyResult =
  | { status: 200; body: { id: string; state: WireState; state_changed_at: string } }
  | { status: 404 | 409 | 422; body: { error: string; reason: string } };

// transition() only checks lifecycle legality. Report kind is checked here. The PIN is checked by
// the route before this runs. Check, update and event rows share one transaction.
export function applyVerify(db: Database.Database, id: string, target: VerifyState, reason: string | undefined): VerifyResult {
  const run = db.transaction((): VerifyResult => {
    const row = db
      .prepare("select kind, state, state_changed_at, edge_id from reports where id = ?")
      .get(id) as { kind: Kind; state: WireState; state_changed_at: string | null; edge_id: string | null } | undefined;
    if (!row) return { status: 404, body: { error: "not_found", reason: "no report with that id" } };

    if (row.kind !== KIND_FOR[target]) {
      return {
        status: 422,
        body: { error: "wrong_kind", reason: `${target}: only for ${KIND_FOR[target]} reports, this is ${row.kind}` },
      };
    }

    const current: State = row.state === "received" ? "gateway" : row.state;
    let next: State;
    try {
      next = transition(current, EVENT_FOR[target]);
    } catch (err) {
      if (err instanceof IllegalTransitionError) {
        return { status: 409, body: { error: "illegal_transition", reason: `cannot go from ${row.state} to ${target}` } };
      }
      throw err;
    }

    // Repeat of the event that produced the current state: change nothing, keep the first time and reason.
    if (next === current) {
      return { status: 200, body: { id, state: row.state, state_changed_at: row.state_changed_at ?? "" } };
    }

    const now = new Date().toISOString();
    const event = EVENT_FOR[target];
    const update = db.prepare("update reports set state = ?, state_changed_at = ?, cleared_reason = ? where id = ?");

    if (target === "cleared") {
      // Clear is per edge: every open report on the same edge goes through transition() and gets its
      // own event row, all in this one transaction. The target is among them (it was not a repeat).
      const open = (
        row.edge_id === null
          ? [{ id, state: row.state }] // a hazard row with no edge (not reachable through the API): clear just this one
          : (db
              .prepare("select id, state from reports where kind = 'hazard' and edge_id = ? and state in ('received', 'confirmed') order by rowid")
              .all(row.edge_id) as { id: string; state: WireState }[])
      );
      if (!open.some((o) => o.id === id)) throw new Error("clear did not include the target report"); // R4: never answer 200 with the row untouched
      for (const o of open) {
        const from: State = o.state === "received" ? "gateway" : o.state;
        const to = transition(from, event); // legal from gateway and confirmed
        update.run(to, now, reason ?? null, o.id);
        insertEvent(db, o.id, event, o.state, to as WireState, now, reason ?? null);
      }
    } else {
      update.run(next, now, null, id);
      insertEvent(db, id, event, row.state, next as WireState, now, null);
    }
    return { status: 200, body: { id, state: next as WireState, state_changed_at: now } };
  });
  return run.immediate();
}

// ---- POST /api/alert/:id ------------------------------------------------------------------

export type AlertResult =
  | { status: 200; body: { id: string; locate_requested_at: string } }
  | { status: 404 | 422; body: { error: string; reason: string } };

// Asks the phone to make a sound. Not a state: transition() is not involved and the report's state is
// untouched. The first call stores the time and writes one event row in the same transaction; a repeat
// returns the stored time and writes nothing. Only an SOS can be asked. The PIN is checked by the route.
export function requestLocate(db: Database.Database, id: string): AlertResult {
  const run = db.transaction((): AlertResult => {
    const row = db.prepare("select kind, state, locate_requested_at from reports where id = ?").get(id) as
      | { kind: Kind; state: WireState; locate_requested_at: string | null }
      | undefined;
    if (!row) return { status: 404, body: { error: "not_found", reason: "no report with that id" } };
    if (row.kind !== "sos") return { status: 422, body: { error: "wrong_kind", reason: `locate: only for sos reports, this is ${row.kind}` } };
    if (row.locate_requested_at) return { status: 200, body: { id, locate_requested_at: row.locate_requested_at } };
    const now = new Date().toISOString();
    db.prepare("update reports set locate_requested_at = ? where id = ?").run(now, id);
    insertEvent(db, id, "locate", row.state, row.state, now, null);
    return { status: 200, body: { id, locate_requested_at: now } };
  });
  return run.immediate();
}
