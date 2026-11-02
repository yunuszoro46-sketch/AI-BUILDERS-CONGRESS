// The phone-side store (T06, logic half). Browser only: it uses IndexedDB through `idb`.
//
// Owns: this phone's device id, the reports it has saved, their local state, their delivery bookkeeping (a
// permanent rejection awaiting review, D1), the hazard list copied from the gateway, and a few small meta values.
// Must not: call fetch (invariant 3), write `gateway` on its own (invariant 1: only sync() does, through
// apply("gateway_receipt")), move a state backwards (invariant 2), or change a report's id (invariant 4).
// Every state change goes through transition() in state.ts.
// To extend: add a store in `upgrade` and bump DB_VERSION; never edit an existing store in place.

import { openDB, type IDBPDatabase } from "idb";
import { IllegalTransitionError, transition, type Event, type State } from "./state";
import { validateReport, type Report } from "./validate";

export type NewReport = Omit<Report, "id" | "device_id" | "created_at">;
export type StoredReport = Report & {
  state: State;
  received_at: string | null;
  // T17: a responder asked this phone to make a sound. Set once from the gateway; Stop sets locate_stopped_at.
  locate_requested_at?: string | null;
  locate_stopped_at?: string | null;
  // D1: the gateway refused this report for good (HTTP 400 or 422). Not a state: the report stays `saved`, keeps its
  // id and payload, and is left out of automatic sync until someone retries it on purpose (retryAfterReview).
  rejection?: Rejection | null;
  past_rejections?: (Rejection & { retried_at: string })[];
};

export type Rejection = { rejected_at: string; http_status: 400 | 422; error: string; reason: string | null };

// Delivery is separate from the five locked report states. It is derived, not stored, so it can never disagree
// with `state`: anything past `saved` has been sent; a saved report is pending unless it is awaiting review.
// The middle value is "at_gateway", not "sent": invariant 7 bans "sent" in anything a screen might print.
export type DeliveryStatus = "pending" | "at_gateway" | "requires_review";
export function deliveryStatus(r: StoredReport): DeliveryStatus {
  if (r.state !== "saved") return "at_gateway";
  return r.rejection ? "requires_review" : "pending";
}
export type HazardRow = {
  edge_id: string;
  hazard_type: "blocked" | "flood" | "fire";
  state: "received" | "confirmed";
  received_at: string;
  report_count: number;
};

export class QueueUnavailableError extends Error {
  constructor() {
    super("This browser has no usable IndexedDB; reports cannot be saved on this phone.");
    this.name = "QueueUnavailableError";
  }
}

const DB_VERSION = 1;
const KINDS_FOR_EVENT: Partial<Record<Event, "sos" | "hazard">> = {
  acknowledge: "sos",
  confirm: "hazard",
  clear: "hazard",
};

function validHazardRow(r: unknown): r is HazardRow {
  if (!r || typeof r !== "object") return false;
  const h = r as Record<string, unknown>;
  return (
    typeof h.edge_id === "string" &&
    h.edge_id.length > 0 &&
    (h.hazard_type === "blocked" || h.hazard_type === "flood" || h.hazard_type === "fire") &&
    (h.state === "received" || h.state === "confirmed") &&
    typeof h.received_at === "string" &&
    Number.isInteger(h.report_count) &&
    (h.report_count as number) >= 1
  );
}

export type Queue = Awaited<ReturnType<typeof openQueue>>;

export async function openQueue(opts: { phone?: string; now?: () => Date } = {}) {
  if (typeof indexedDB === "undefined" || !indexedDB) throw new QueueUnavailableError();
  const now = opts.now ?? (() => new Date());
  // One database per ?phone= name, so same-origin iframes in /demo never share a queue.
  const name = `quakeshield-${opts.phone ?? "default"}`;
  let db: IDBPDatabase;
  try {
    db = await openDB(name, DB_VERSION, {
      upgrade(d) {
        d.createObjectStore("reports", { keyPath: "id" }).createIndex("created_at", "created_at");
        d.createObjectStore("hazards", { keyPath: "edge_id" });
        d.createObjectStore("meta", { keyPath: "key" });
      },
    });
  } catch {
    throw new QueueUnavailableError();
  }

  async function getMeta(key: string): Promise<string | null> {
    return ((await db.get("meta", key)) as { value: string } | undefined)?.value ?? null;
  }
  async function setMeta(key: string, value: string): Promise<void> {
    await db.put("meta", { key, value });
  }

  async function deviceId(): Promise<string> {
    const existing = await getMeta("device_id");
    if (existing) return existing;
    // Two callers racing on first run must end up with the same id.
    const tx = db.transaction("meta", "readwrite");
    const row = (await tx.store.get("device_id")) as { value: string } | undefined;
    const id = row?.value ?? crypto.randomUUID();
    if (!row) await tx.store.put({ key: "device_id", value: id });
    await tx.done;
    return id;
  }

  // Read, change and write one report in a single transaction.
  async function mutate(id: string, fn: (r: StoredReport) => StoredReport): Promise<StoredReport> {
    const tx = db.transaction("reports", "readwrite");
    const r = (await tx.store.get(id)) as StoredReport | undefined;
    if (!r) {
      tx.abort();
      await tx.done.catch(() => {});
      throw new Error(`report not found: ${id}`);
    }
    let next: StoredReport;
    try {
      next = fn(r);
    } catch (e) {
      tx.abort();
      await tx.done.catch(() => {});
      throw e;
    }
    await tx.store.put(next);
    await tx.done;
    return next;
  }

  return {
    deviceId,
    getMeta,
    setMeta,

    // The Save action: the only place a report is born, and it is born `saved` (invariant 1).
    async save(input: NewReport): Promise<StoredReport> {
      const candidate = {
        ...input,
        id: crypto.randomUUID(),
        device_id: await deviceId(),
        created_at: now().toISOString(),
      };
      const v = validateReport(candidate);
      if (!v.ok) throw new Error(`invalid report: ${v.reason}`);
      const stored: StoredReport = { ...v.report, state: "saved", received_at: null };
      await db.add("reports", stored);
      return stored;
    },

    async get(id: string): Promise<StoredReport | null> {
      return ((await db.get("reports", id)) as StoredReport | undefined) ?? null;
    },

    // Newest first.
    async list(): Promise<StoredReport[]> {
      const all = (await db.getAll("reports")) as StoredReport[];
      return all.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
    },

    // Every report still in state `saved`, oldest first, including those awaiting review.
    async listSaved(): Promise<StoredReport[]> {
      return (await this.list()).filter((r) => r.state === "saved").reverse();
    },

    // What automatic sync may send: saved and not awaiting review, oldest first.
    async listPending(): Promise<StoredReport[]> {
      return (await this.listSaved()).filter((r) => deliveryStatus(r) === "pending");
    },

    // D1. Only a report the gateway has not accepted can be refused; the server is authoritative once it has it.
    async markRequiresReview(id: string, rejection: Rejection): Promise<StoredReport> {
      return mutate(id, (r) => {
        if (r.state !== "saved") throw new Error(`only a saved report can need review; ${id} is ${r.state}`);
        return { ...r, rejection };
      });
    },

    // An explicit retry (a person pressed Retry). Same id, same payload; the old rejection is kept for review.
    async retryAfterReview(id: string, at: string): Promise<StoredReport> {
      return mutate(id, (r) => {
        const { rejection } = r;
        if (r.state !== "saved" || !rejection) throw new Error(`report ${id} is not awaiting review`);
        return { ...r, rejection: null, past_rejections: [...(r.past_rejections ?? []), { ...rejection, retried_at: at }] };
      });
    },

    // The only way a stored state changes. Reads and writes in one transaction, so two callers cannot
    // lose each other's update. `received_at` comes from the gateway receipt and is kept from the first one.
    async apply(id: string, event: Event, receivedAt?: string): Promise<StoredReport> {
      if (event === "gateway_receipt" && !receivedAt) throw new Error("gateway_receipt needs received_at");
      const tx = db.transaction("reports", "readwrite");
      const r = (await tx.store.get(id)) as StoredReport | undefined;
      if (!r) {
        tx.abort();
        await tx.done.catch(() => {});
        throw new Error(`report not found: ${id}`);
      }
      const need = KINDS_FOR_EVENT[event];
      if (need && r.kind !== need) {
        tx.abort();
        await tx.done.catch(() => {});
        throw new Error(`${event} applies to ${need} reports only, not ${r.kind}`);
      }
      let next: State;
      try {
        next = transition(r.state, event);
      } catch (e) {
        tx.abort();
        await tx.done.catch(() => {});
        throw e instanceof IllegalTransitionError ? e : new Error(String(e));
      }
      const updated: StoredReport = {
        ...r,
        state: next,
        received_at: event === "gateway_receipt" && !r.received_at ? (receivedAt as string) : r.received_at,
      };
      await tx.store.put(updated);
      await tx.done;
      return updated;
    },

    // T17. The gateway's request is remembered once (the first time wins) and never moves a state.
    async noteLocate(id: string, at: string): Promise<StoredReport> {
      return mutate(id, (r) => {
        if (r.kind !== "sos") throw new Error("locate applies to sos reports only");
        return r.locate_requested_at ? r : { ...r, locate_requested_at: at };
      });
    },
    async stopLocate(id: string, at: string): Promise<StoredReport> {
      return mutate(id, (r) => (r.locate_stopped_at ? r : { ...r, locate_stopped_at: at }));
    },
    // Asked, and not yet stopped: the screen plays the tone for these while the app is open.
    async pendingLocate(): Promise<StoredReport[]> {
      return (await this.list()).filter((r) => r.locate_requested_at && !r.locate_stopped_at);
    },

    // The phone's hazard list is the gateway's list: replaced whole, all or nothing (plan section 4).
    async replaceHazards(rows: HazardRow[]): Promise<void> {
      for (const r of rows) if (!validHazardRow(r)) throw new Error(`invalid hazard row: ${JSON.stringify(r)}`);
      const tx = db.transaction("hazards", "readwrite");
      await tx.store.clear();
      for (const r of rows) await tx.store.put(r);
      await tx.done;
    },

    async hazards(): Promise<HazardRow[]> {
      return (await db.getAll("hazards")) as HazardRow[];
    },

    close() {
      db.close();
    },
  };
}
