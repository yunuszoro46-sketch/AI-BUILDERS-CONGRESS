import type Database from "better-sqlite3";
import { IllegalTransitionError, transition, type Event, type State } from "./state";
import type { Report } from "./validate";

// Gateway-side queries and the verify logic behind /api/*. Routes stay thin; this is what tests
// exercise through them. Wire state words are received / acknowledged / confirmed / cleared.

export type WireState = "received" | "acknowledged" | "confirmed" | "cleared";
type Kind = "sos" | "hazard";

// ---- POST /api/report ---------------------------------------------------------------------

// Inserts once. A repeat id returns the stored receipt text unchanged, whatever the new body says.
export function saveReport(db: Database.Database, r: Report): string {
  const run = db.transaction((): string => {
    const existing = db.prepare("select receipt from reports where id = ?").get(r.id) as { receipt: string } | undefined;
    if (existing) return existing.receipt;

    const received_at = new Date().toISOString();
    const receipt = JSON.stringify({ node: "gateway", id: r.id, state: "received", received_at });
    db.prepare(
      `insert into reports (id, kind, device_id, created_at, lat, lon, accuracy_m, location_source,
         people, situation, hazard_type, edge_id, note, lang, app_version, state, received_at, receipt)
       values (@id, @kind, @device_id, @created_at, @lat, @lon, @accuracy_m, @location_source,
         @people, @situation, @hazard_type, @edge_id, @note, @lang, @app_version, 'received', @received_at, @receipt)`,
    ).run({
      ...r,
      people: r.people ?? null,
      situation: r.situation ?? null,
      hazard_type: r.hazard_type ?? null,
      edge_id: r.edge_id ?? null,
      note: r.note ?? null,
      received_at,
      receipt,
    });
    return receipt;
  });
  return run.immediate();
}

// ---- GET /api/status/:id ------------------------------------------------------------------

export function getStatus(db: Database.Database, id: string) {
  const row = db.prepare("select id, kind, state, received_at from reports where id = ?").get(id) as
    | { id: string; kind: Kind; state: WireState; received_at: string }
    | undefined;
  return row ? { node: "gateway" as const, id: row.id, kind: row.kind, state: row.state, received_at: row.received_at } : null;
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
      `select id, kind, device_id, created_at, lat, lon, accuracy_m, location_source, people, situation,
         hazard_type, edge_id, note, lang, app_version, state, received_at, state_changed_at, cleared_reason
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
// the route before this runs. Check and update share one transaction.
export function applyVerify(db: Database.Database, id: string, target: VerifyState, reason: string | undefined): VerifyResult {
  const run = db.transaction((): VerifyResult => {
    const row = db
      .prepare("select kind, state, state_changed_at from reports where id = ?")
      .get(id) as { kind: Kind; state: WireState; state_changed_at: string | null } | undefined;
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
    db.prepare("update reports set state = ?, state_changed_at = ?, cleared_reason = ? where id = ?").run(
      next,
      now,
      next === "cleared" ? (reason ?? null) : null,
      id,
    );
    return { status: 200, body: { id, state: next as WireState, state_changed_at: now } };
  });
  return run.immediate();
}
