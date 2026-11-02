// The phone-to-gateway sync (T07, logic half). Browser only.
//
// Owns: sending pending reports (saved and not awaiting review), recording a permanent 400/422 refusal as
// requires_review (D1), reading back status, copying the hazard list, and the timing of when to do that.
// Must not: touch the network any way except through the injected `gatewayFetch` (so /demo can
// simulate a dead radio), set `gateway` unless the body says node === "gateway" (invariant 1), move a
// state backwards (invariant 2), or change a report's id or body on retry (invariant 4). All state
// changes go through queue.apply(), which calls transition().
// To extend: add a step inside runOnce(); keep each step in its own try/catch.

import type { Queue, Rejection, StoredReport } from "./queue";
import type { Event } from "./state";

export type GatewayFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type SyncResult = {
  sent: number; // reports the gateway receipted this run
  received: number; // same as sent; kept for the strip
  updated: number; // reports whose state moved on from a status answer
  hazards_replaced: boolean;
  reachable: boolean; // a valid gateway answer arrived this run
  errors: string[];
};

export const CALL_TIMEOUT_MS = 5000;
export const FAST_MS = 5000;
export const SLOW_MS = 30_000;
const MAX_CONSECUTIVE_FAILURES = 2;
const ISO_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

// The default seam: the real fetch to the page's own origin. /demo replaces it with a switchable one.
export const defaultGatewayFetch: GatewayFetch = (path, init) => fetch(path, { cache: "no-store", ...init });

// Exactly the plan-section-4 fields, always in this order, so a retry is byte-identical.
function toWire(r: StoredReport): string {
  return JSON.stringify({
    id: r.id,
    kind: r.kind,
    device_id: r.device_id,
    created_at: r.created_at,
    lat: r.lat,
    lon: r.lon,
    accuracy_m: r.accuracy_m,
    location_source: r.location_source,
    people: r.people,
    situation: r.situation,
    hazard_type: r.hazard_type,
    edge_id: r.edge_id,
    note: r.note,
    name: r.name,
    blood_group: r.blood_group,
    age: r.age,
    lang: r.lang,
    app_version: r.app_version,
  });
}

// D1. A 400 or 422 carrying the gateway's own error body ({error: string}) is a permanent refusal. Anything else,
// including a 400 page from a captive portal, a 5xx, a timeout or no answer, stays retryable.
const REJECTION_TEXT_MAX = 200; // code points kept of the gateway's error and reason
const clip = (text: string) => [...text].slice(0, REJECTION_TEXT_MAX).join("");
function permanentRejection(status: number, body: unknown, at: string): Rejection | null {
  if (status !== 400 && status !== 422) return null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { error, reason } = body as Record<string, unknown>;
  if (typeof error !== "string" || error === "") return null;
  return {
    rejected_at: at,
    http_status: status,
    error: clip(error),
    reason: typeof reason === "string" ? clip(reason) : null,
  };
}

const EVENT_FOR_STATUS: Record<string, Event | undefined> = {
  acknowledged: "acknowledge",
  confirmed: "confirm",
  cleared: "clear",
};

export function createSync(deps: { queue: Queue; gatewayFetch?: GatewayFetch; now?: () => Date }) {
  const { queue } = deps;
  const gatewayFetch = deps.gatewayFetch ?? defaultGatewayFetch;
  const now = deps.now ?? (() => new Date());
  let inFlight: Promise<SyncResult> | null = null;

  // One call: 5 s limit for the answer and its body. Returns null if nothing usable came back.
  async function call(path: string, init?: RequestInit): Promise<{ status: number; ok: boolean; json: unknown } | "network"> {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), CALL_TIMEOUT_MS);
    const aborted = new Promise<never>((_, rej) => ac.signal.addEventListener("abort", () => rej(new Error("timeout"))));
    aborted.catch(() => {});
    try {
      const work = (async () => {
        const res = await gatewayFetch(path, { ...init, signal: ac.signal });
        let json: unknown = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }
        return { status: res.status, ok: res.ok, json };
      })();
      return await Promise.race([work, aborted]);
    } catch {
      return "network";
    } finally {
      clearTimeout(timer);
    }
  }

  async function runOnce(): Promise<SyncResult> {
    const out: SyncResult = { sent: 0, received: 0, updated: 0, hazards_replaced: false, reachable: false, errors: [] };
    let failures = 0;
    const seen = async () => {
      out.reachable = true;
      await queue.setMeta("gateway_last_seen", now().toISOString());
    };

    // 1. Send every pending report (saved and not awaiting review), oldest first.
    for (const r of await queue.listPending()) {
      if (failures >= MAX_CONSECUTIVE_FAILURES) break;
      try {
        const res = await call("/api/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: toWire(r) });
        if (res === "network") { failures++; out.errors.push(`send ${r.id}: no answer`); continue; }
        // A 5xx means the gateway is unwell: count it like a missing answer so a run does not hammer it.
        if (res.status >= 500) { failures++; out.errors.push(`send ${r.id}: gateway error (HTTP ${res.status})`); continue; }
        failures = 0;
        const rejection = permanentRejection(res.status, res.json, now().toISOString());
        if (rejection) {
          await queue.markRequiresReview(r.id, rejection);
          out.errors.push(`send ${r.id}: refused by the gateway (HTTP ${res.status}); needs review`);
          continue;
        }
        const b = res.json as Record<string, unknown> | null;
        // Invariant 1: only a receipt that says node "gateway", for this id, in state received.
        if (!res.ok || !b || b.node !== "gateway" || b.id !== r.id || b.state !== "received" || typeof b.received_at !== "string" || !ISO_Z.test(b.received_at)) {
          out.errors.push(`send ${r.id}: not a gateway receipt (HTTP ${res.status})`);
          continue;
        }
        await queue.apply(r.id, "gateway_receipt", b.received_at);
        await seen();
        out.sent++;
        out.received++;
      } catch (e) {
        out.errors.push(`send ${r.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // 2. Ask about reports the gateway has that can still change: gateway (SOS and hazard), confirmed (hazard),
    // and an acknowledged SOS, because a responder can still ask that phone to make a sound (T17).
    const open = (await queue.list()).filter((r) => r.state === "gateway" || r.state === "confirmed" || (r.state === "acknowledged" && r.kind === "sos"));
    for (const r of open) {
      if (failures >= MAX_CONSECUTIVE_FAILURES) break;
      try {
        const res = await call(`/api/status/${r.id}`);
        if (res === "network") { failures++; out.errors.push(`status ${r.id}: no answer`); continue; }
        if (res.status >= 500) { failures++; out.errors.push(`status ${r.id}: gateway error (HTTP ${res.status})`); continue; }
        failures = 0;
        const b = res.json as Record<string, unknown> | null;
        if (!res.ok || !b || b.node !== "gateway" || b.id !== r.id || b.kind !== r.kind || typeof b.state !== "string") continue;
        await seen();
        // T17: remember a responder's request to make a sound. Only a valid time from the gateway counts.
        if (r.kind === "sos" && typeof b.locate_requested_at === "string" && ISO_Z.test(b.locate_requested_at)) {
          try {
            await queue.noteLocate(r.id, b.locate_requested_at);
          } catch {
            // The report is gone or not an SOS: nothing to remember.
          }
        }
        const ev = EVENT_FOR_STATUS[b.state];
        if (!ev) continue; // "received": nothing new
        try {
          const after = await queue.apply(r.id, ev);
          if (after.state !== r.state) out.updated++;
        } catch {
          // A stale or out-of-order answer: ignore it, the state stays where it is.
        }
      } catch (e) {
        out.errors.push(`status ${r.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // 3. The hazard list, replaced whole in one transaction.
    if (failures < MAX_CONSECUTIVE_FAILURES) {
      try {
        const res = await call("/api/hazards");
        if (res === "network" || res.status >= 500) {
          failures++;
          out.errors.push(res === "network" ? "hazards: no answer" : `hazards: gateway error (HTTP ${res.status})`);
        } else {
          const b = res.json as Record<string, unknown> | null;
          if (res.ok && b && typeof b.as_of === "string" && ISO_Z.test(b.as_of) && Array.isArray(b.hazards)) {
            await queue.replaceHazards(b.hazards as never);
            await queue.setMeta("hazards_as_of", b.as_of);
            await seen();
            out.hazards_replaced = true;
          } else {
            out.errors.push(`hazards: unusable answer (HTTP ${res.status})`);
          }
        }
      } catch (e) {
        out.errors.push(`hazards: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return out;
  }

  // One run at a time: a second call while one is running gets the same promise.
  return function sync(): Promise<SyncResult> {
    if (!inFlight) inFlight = runOnce().finally(() => { inFlight = null; });
    return inFlight;
  };
}

export type LoopEnv = {
  isHidden(): boolean;
  onFocus(cb: () => void): () => void;
  onVisible(cb: () => void): () => void;
};

// The browser's real environment. Kept apart so tests can pass a fake.
export function browserLoopEnv(): LoopEnv {
  return {
    isHidden: () => document.visibilityState === "hidden",
    onFocus: (cb) => { window.addEventListener("focus", cb); return () => window.removeEventListener("focus", cb); },
    onVisible: (cb) => {
      const h = () => { if (document.visibilityState === "visible") cb(); };
      document.addEventListener("visibilitychange", h);
      return () => document.removeEventListener("visibilitychange", h);
    },
  };
}

// Runs sync now, then every 5 s while the gateway answered and every 30 s otherwise. Never while hidden.
export function startSyncLoop(opts: { sync: () => Promise<SyncResult>; env: LoopEnv }) {
  const { sync, env } = opts;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const clear = () => { if (timer) clearTimeout(timer); timer = null; };
  const schedule = (ms: number) => { clear(); if (!stopped) timer = setTimeout(run, ms); };
  async function run() {
    clear();
    if (stopped || env.isHidden()) return; // a visibility event restarts it
    let next = SLOW_MS;
    try {
      next = (await sync()).reachable ? FAST_MS : SLOW_MS;
    } catch {
      next = SLOW_MS;
    }
    schedule(next);
  }
  const offFocus = env.onFocus(() => void run());
  const offVisible = env.onVisible(() => void run());
  void run();
  return {
    kick() { void run(); }, // after a save
    stop() { stopped = true; clear(); offFocus(); offVisible(); },
  };
}
