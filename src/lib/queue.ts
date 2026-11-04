// The phone-side store (T06, logic half). Browser only: it uses IndexedDB through `idb`.
//
// Owns: this phone's device id, the reports it has saved, their local state, their delivery bookkeeping (a
// permanent rejection awaiting review, D1), removing a received report's local copy (S7.1), and a few small meta values.
// Must not: call fetch (invariant 3), write `gateway` on its own (invariant 1: only sync() does, through
// apply("gateway_receipt")), move a state backwards (invariant 2), or change a report's id (invariant 4).
// Every state change goes through transition() in state.ts.
// To extend: add a step in `upgrade` and bump DB_VERSION; never edit an existing store in place. Version 2 (S7.1) dropped
// the hazards store that held the retired /api/hazards list.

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

// S7.1: the server has this report (receipt, or a coordinator has seen it), so its copy may leave this phone.
export function onServer(r: Pick<StoredReport, "state">): boolean {
  return r.state === "gateway" || r.state === "acknowledged";
}

export type Rejection = { rejected_at: string; http_status: 400 | 422; error: string; reason: string | null };

// Delivery is separate from the five locked report states. It is derived, not stored, so it can never disagree
// with `state`: anything past `saved` has been sent; a saved report is pending unless it is awaiting review.
// The middle value is "at_gateway", not "sent": invariant 7 bans "sent" in anything a screen might print.
export type DeliveryStatus = "pending" | "at_gateway" | "requires_review";
export function deliveryStatus(r: StoredReport): DeliveryStatus {
  if (r.state !== "saved") return "at_gateway";
  return r.rejection ? "requires_review" : "pending";
}
// S7.1: removeReceived refused because of the report itself (already gone, or not on the server yet), not storage.
export class NotRemovableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotRemovableError";
  }
}

export class QueueUnavailableError extends Error {
  constructor() {
    super("This browser has no usable IndexedDB; reports cannot be saved on this phone.");
    this.name = "QueueUnavailableError";
  }
}

const DB_VERSION = 2;
const KINDS_FOR_EVENT: Partial<Record<Event, "sos" | "hazard">> = {
  acknowledge: "sos",
  confirm: "hazard",
  clear: "hazard",
};

export type Queue = Awaited<ReturnType<typeof openQueue>>;

export async function openQueue(opts: { phone?: string; now?: () => Date } = {}) {
  if (typeof indexedDB === "undefined" || !indexedDB) throw new QueueUnavailableError();
  const now = opts.now ?? (() => new Date());
  // One database per ?phone= name, so same-origin iframes in /demo never share a queue.
  const name = `quakeshield-${opts.phone ?? "default"}`;
  let db: IDBPDatabase;
  try {
    db = await openDB(name, DB_VERSION, {
      upgrade(d, oldVersion) {
        if (oldVersion < 1) {
          d.createObjectStore("reports", { keyPath: "id" }).createIndex("created_at", "created_at");
          d.createObjectStore("meta", { keyPath: "key" });
        }
        // v1 -> v2: only the unused hazards store goes; reports and meta are kept untouched.
        if (oldVersion < 2 && d.objectStoreNames.contains("hazards")) d.deleteObjectStore("hazards");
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

    // S7.1 (shared phones): remove a report's copy from this phone. Only once the server has it (gateway or
    // acknowledged); before that this copy may be the only one. Checked here, in one transaction, against the stored state
    // now, so a sync running at the same time cannot make it remove a report that is not received. The server's report is
    // never touched: this module has no network access (invariant 3).
    async removeReceived(id: string): Promise<void> {
      const tx = db.transaction("reports", "readwrite");
      const r = (await tx.store.get(id)) as StoredReport | undefined;
      if (!r || !onServer(r)) {
        tx.abort();
        await tx.done.catch(() => {});
        throw new NotRemovableError(r ? `report ${id} is not received by the server yet (${r.state})` : `report not found: ${id}`);
      }
      await tx.store.delete(id);
      await tx.done;
    },

    close() {
      db.close();
    },
  };
}
