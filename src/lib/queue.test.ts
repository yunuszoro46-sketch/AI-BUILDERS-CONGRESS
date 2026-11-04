import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { openDB } from "idb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deliveryStatus, NotRemovableError, openQueue, QueueUnavailableError, type NewReport, type Rejection } from "./queue";
import { IllegalTransitionError } from "./state";
import { isUuid } from "./validate";

// T06 (logic half): the phone-side store. Every rule here is a CLAUDE.md invariant or plan section 4.

const sos: NewReport = {
  kind: "sos",
  lat: 23.7691,
  lon: 90.3668,
  accuracy_m: 12,
  location_source: "gnss",
  people: "1",
  situation: "unknown",
  lang: "bn",
  app_version: "0.1.0",
};
const hazard: NewReport = {
  kind: "hazard",
  lat: 23.7691,
  lon: 90.3668,
  accuracy_m: 20,
  location_source: "manual",
  hazard_type: "blocked",
  edge_id: "1-2-0",
  lang: "en",
  app_version: "0.1.0",
};

beforeEach(() => {
  // A brand-new empty IndexedDB for every test.
  globalThis.indexedDB = new IDBFactory();
});

describe("device id", () => {
  it("is a lowercase uuid made on first run and kept after reopening", async () => {
    const q1 = await openQueue();
    const id = await q1.deviceId();
    expect(isUuid(id)).toBe(true);
    q1.close();
    const q2 = await openQueue();
    expect(await q2.deviceId()).toBe(id);
  });
  it("is different for each ?phone= namespace (same-origin iframes must not share a queue)", async () => {
    const a = await openQueue({ phone: "A" });
    const b = await openQueue({ phone: "B" });
    expect(await a.deviceId()).not.toBe(await b.deviceId());
    await a.save(sos);
    expect(await b.list()).toHaveLength(0);
    expect(await a.list()).toHaveLength(1);
  });
});

describe("save (invariants 1, 3, 4)", () => {
  it("writes state saved with a fresh uuid, this phone's device id and an ISO created_at", async () => {
    const q = await openQueue({ now: () => new Date("2026-11-03T10:00:00.000Z") });
    const r = await q.save(sos);
    expect(r.state).toBe("saved");
    expect(isUuid(r.id)).toBe(true);
    expect(r.device_id).toBe(await q.deviceId());
    expect(r.created_at).toBe("2026-11-03T10:00:00.000Z");
    expect(r.received_at).toBeNull();
  });
  it("ignores an id, state or device_id passed by the caller", async () => {
    const q = await openQueue();
    const evil = { ...sos, id: "11111111-1111-1111-1111-111111111111", state: "gateway", device_id: "x" } as unknown as NewReport;
    const r = await q.save(evil);
    expect(r.id).not.toBe("11111111-1111-1111-1111-111111111111");
    expect(r.state).toBe("saved");
    expect(r.device_id).toBe(await q.deviceId());
  });
  it("keeps name, blood_group and age on an SOS, and refuses them on a hazard", async () => {
    const q = await openQueue();
    const r = await q.save({ ...sos, name: "Rahim Uddin", blood_group: "O+", age: 34 });
    expect(await q.get(r.id)).toMatchObject({ name: "Rahim Uddin", blood_group: "O+", age: 34 });
    await expect(q.save({ ...hazard, blood_group: "O+" })).rejects.toThrow(/blood_group/);
  });
  it("two saves get two different ids; the id never changes afterwards", async () => {
    const q = await openQueue();
    const a = await q.save(sos);
    const b = await q.save(sos);
    expect(a.id).not.toBe(b.id);
    await q.apply(a.id, "gateway_receipt", "2026-11-03T10:00:05.000Z");
    expect((await q.get(a.id))?.id).toBe(a.id);
  });
  it("is still there after closing and reopening (survives a reload)", async () => {
    const q1 = await openQueue();
    const r = await q1.save(sos);
    q1.close();
    const q2 = await openQueue();
    expect(await q2.get(r.id)).toEqual(r);
  });
  it("never calls fetch (the SOS path has no network dependency)", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const q = await openQueue();
    await q.save(sos);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it("rejects an invalid report and stores nothing", async () => {
    const q = await openQueue();
    await expect(q.save({ ...sos, lat: 999 })).rejects.toThrow(/lat/);
    await expect(q.save({ ...sos, kind: "other" } as unknown as NewReport)).rejects.toThrow();
    expect(await q.list()).toHaveLength(0);
  });
  it("refuses a note over 140 characters", async () => {
    const q = await openQueue();
    await expect(q.save({ ...sos, note: "x".repeat(141) })).rejects.toThrow(/note/);
  });
});

describe("list", () => {
  it("returns newest first, and listSaved only the reports still in state saved", async () => {
    let t = 0;
    const q = await openQueue({ now: () => new Date(Date.UTC(2026, 10, 3, 10, 0, t++)) });
    const a = await q.save(sos);
    const b = await q.save(hazard);
    const c = await q.save(sos);
    expect((await q.list()).map((r) => r.id)).toEqual([c.id, b.id, a.id]);
    await q.apply(b.id, "gateway_receipt", "2026-11-03T10:01:00.000Z");
    expect((await q.listSaved()).map((r) => r.id)).toEqual([a.id, c.id]);
  });
});

describe("apply (invariants 1 and 2)", () => {
  it("gateway_receipt moves saved to gateway and records received_at", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    const g = await q.apply(r.id, "gateway_receipt", "2026-11-03T10:00:05.000Z");
    expect(g.state).toBe("gateway");
    expect(g.received_at).toBe("2026-11-03T10:00:05.000Z");
  });
  it("a repeated receipt changes nothing, not even received_at", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    await q.apply(r.id, "gateway_receipt", "2026-11-03T10:00:05.000Z");
    const again = await q.apply(r.id, "gateway_receipt", "2026-11-03T10:09:00.000Z");
    expect(again.state).toBe("gateway");
    expect(again.received_at).toBe("2026-11-03T10:00:05.000Z");
  });
  it("acknowledge on a saved report throws and leaves it saved", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    await expect(q.apply(r.id, "acknowledge")).rejects.toBeInstanceOf(IllegalTransitionError);
    expect((await q.get(r.id))?.state).toBe("saved");
  });
  it("states never move backwards: a receipt after acknowledge throws", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    await q.apply(r.id, "gateway_receipt", "2026-11-03T10:00:05.000Z");
    await q.apply(r.id, "acknowledge");
    await expect(q.apply(r.id, "gateway_receipt", "2026-11-03T10:00:09.000Z")).rejects.toBeInstanceOf(IllegalTransitionError);
    expect((await q.get(r.id))?.state).toBe("acknowledged");
  });
  it("confirm and clear are for hazards only, acknowledge for SOS only", async () => {
    const q = await openQueue();
    const s = await q.save(sos);
    const h = await q.save(hazard);
    await q.apply(s.id, "gateway_receipt", "2026-11-03T10:00:05.000Z");
    await q.apply(h.id, "gateway_receipt", "2026-11-03T10:00:05.000Z");
    await expect(q.apply(s.id, "confirm")).rejects.toThrow(/hazard/);
    await expect(q.apply(h.id, "acknowledge")).rejects.toThrow(/sos/i);
    expect((await q.apply(h.id, "confirm")).state).toBe("confirmed");
    expect((await q.apply(h.id, "clear")).state).toBe("cleared");
  });
  it("a receipt needs a received_at, and an unknown id throws", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    await expect(q.apply(r.id, "gateway_receipt")).rejects.toThrow(/received_at/);
    await expect(q.apply("22222222-2222-2222-2222-222222222222", "acknowledge")).rejects.toThrow(/not found/i);
  });
  it("two applies at the same moment end in one legal state (no lost update)", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    await Promise.all([
      q.apply(r.id, "gateway_receipt", "2026-11-03T10:00:05.000Z"),
      q.apply(r.id, "gateway_receipt", "2026-11-03T10:00:05.000Z"),
    ]);
    expect((await q.get(r.id))?.state).toBe("gateway");
  });
});

describe("locate request (T17): the phone remembers a responder asked it to make a sound", () => {
  const at = "2026-11-03T10:05:00.000Z";
  it("noteLocate stores the time once; a later, different time is ignored", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    expect((await q.noteLocate(r.id, at)).locate_requested_at).toBe(at);
    expect((await q.noteLocate(r.id, "2026-11-03T11:00:00.000Z")).locate_requested_at).toBe(at);
  });
  it("pendingLocate lists asked SOS reports until Stop; Stop is remembered after reopening", async () => {
    const q1 = await openQueue();
    const a = await q1.save(sos);
    const b = await q1.save(sos);
    await q1.noteLocate(a.id, at);
    await q1.noteLocate(b.id, at);
    expect((await q1.pendingLocate()).map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
    await q1.stopLocate(a.id, "2026-11-03T10:06:00.000Z");
    q1.close();
    const q2 = await openQueue();
    expect((await q2.pendingLocate()).map((r) => r.id)).toEqual([b.id]);
    // The same request arriving again after Stop does not start the tone again.
    await q2.noteLocate(a.id, at);
    expect((await q2.pendingLocate()).map((r) => r.id)).toEqual([b.id]);
  });
  it("is for an SOS only, and an unknown id throws; it never changes the report's state", async () => {
    const q = await openQueue();
    const h = await q.save(hazard);
    await expect(q.noteLocate(h.id, at)).rejects.toThrow(/sos/i);
    await expect(q.noteLocate("22222222-2222-2222-2222-222222222222", at)).rejects.toThrow(/not found/i);
    const s = await q.save(sos);
    await q.noteLocate(s.id, at);
    expect((await q.get(s.id))?.state).toBe("saved");
  });
});

describe("delivery status and permanent rejection (D1)", () => {
  const rejection400: Rejection = { rejected_at: "2026-11-03T10:00:10.000Z", http_status: 400, error: "invalid_report", reason: "edge_id: x" };
  it("deliveryStatus: pending while saved, at_gateway once the gateway has it, requires_review after a rejection", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    expect(deliveryStatus(r)).toBe("pending");
    await q.markRequiresReview(r.id, rejection400);
    expect(deliveryStatus((await q.get(r.id))!)).toBe("requires_review");
    await q.retryAfterReview(r.id, "2026-11-03T10:05:00.000Z");
    await q.apply(r.id, "gateway_receipt", "2026-11-03T10:06:00.000Z");
    expect(deliveryStatus((await q.get(r.id))!)).toBe("at_gateway");
  });
  it("marking never changes the state, the id or the payload", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    const after = await q.markRequiresReview(r.id, rejection400);
    const { rejection, ...rest } = after;
    expect(rejection).toEqual(rejection400);
    expect(rest).toEqual(r);
  });
  it("listPending leaves out reports that need review; list and listSaved still show them", async () => {
    const q = await openQueue();
    const a = await q.save(sos);
    const b = await q.save(sos);
    await q.markRequiresReview(a.id, rejection400);
    expect((await q.listPending()).map((r) => r.id)).toEqual([b.id]);
    expect((await q.listSaved()).map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
    expect((await q.list()).map((r) => r.id)).toContain(a.id);
  });
  it("a report the gateway already has cannot be marked rejected (the server is authoritative)", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    await q.apply(r.id, "gateway_receipt", "2026-11-03T10:00:05.000Z");
    await expect(q.markRequiresReview(r.id, rejection400)).rejects.toThrow(/saved/);
    expect(deliveryStatus((await q.get(r.id))!)).toBe("at_gateway");
  });
  it("retryAfterReview only works on a report that needs review, and keeps the old rejection in past_rejections", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    await expect(q.retryAfterReview(r.id, "2026-11-03T10:05:00.000Z")).rejects.toThrow(/review/);
    await q.markRequiresReview(r.id, rejection400);
    const after = await q.retryAfterReview(r.id, "2026-11-03T10:05:00.000Z");
    expect(after.rejection).toBeNull();
    expect(after.past_rejections).toEqual([{ ...rejection400, retried_at: "2026-11-03T10:05:00.000Z" }]);
    expect(after.id).toBe(r.id);
    expect(after.state).toBe("saved");
  });
  it("a rejection survives closing and reopening", async () => {
    const q1 = await openQueue();
    const r = await q1.save(sos);
    await q1.markRequiresReview(r.id, rejection400);
    q1.close();
    const q2 = await openQueue();
    expect((await q2.get(r.id))!.rejection).toEqual(rejection400);
  });
});

// S7.1: the hazards store held the retired /api/hazards list. Version 2 drops it; reports and meta stay as they are.
describe("upgrade from version 1 (the hazards store is dropped, nothing else)", () => {
  it("a version-1 database keeps its reports, their states and its meta; the hazards store is gone", async () => {
    const old = await openDB("quakeshield-default", 1, {
      upgrade(d) {
        d.createObjectStore("reports", { keyPath: "id" }).createIndex("created_at", "created_at");
        d.createObjectStore("hazards", { keyPath: "edge_id" });
        d.createObjectStore("meta", { keyPath: "key" });
      },
    });
    const queued = { ...sos, id: "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f780001", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00.000Z", state: "saved", received_at: null };
    const received = { ...queued, id: "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f780002", created_at: "2026-11-03T10:01:00.000Z", state: "gateway", received_at: "2026-11-03T10:01:05.000Z" };
    await old.put("reports", queued);
    await old.put("reports", received);
    await old.put("hazards", { edge_id: "1-2-0", hazard_type: "blocked", state: "received", received_at: "2026-11-03T10:00:00.000Z", report_count: 1 });
    await old.put("meta", { key: "device_id", value: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10" });
    old.close();

    const q = await openQueue();
    expect(await q.get(queued.id)).toEqual(queued);
    expect(await q.get(received.id)).toEqual(received);
    expect((await q.listPending()).map((r) => r.id)).toEqual([queued.id]); // the queued report is still sent
    expect(await q.deviceId()).toBe("9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10");
    q.close();
    const after = await openDB("quakeshield-default");
    expect([...after.objectStoreNames].sort()).toEqual(["meta", "reports"]);
    after.close();
  });
  it("a new database has only reports and meta", async () => {
    (await openQueue()).close();
    const d = await openDB("quakeshield-default");
    expect([...d.objectStoreNames].sort()).toEqual(["meta", "reports"]);
    d.close();
  });
});

// S7.1 (shared phones): a citizen may remove a report's local copy, but only once the server has it. Before that, the
// phone's copy may be the only one. Nothing here touches the network: the server's report is never affected.
describe("remove from this phone", () => {
  const RECEIVED = "2026-11-03T10:00:05.000Z";
  it("a received report and an acknowledged report can be removed; the other reports and meta stay", async () => {
    const q = await openQueue();
    const a = await q.save(sos);
    const b = await q.save(sos);
    const keep = await q.save(sos);
    await q.apply(a.id, "gateway_receipt", RECEIVED);
    await q.apply(b.id, "gateway_receipt", RECEIVED);
    await q.apply(b.id, "acknowledge");
    await q.setMeta("persist_asked", "yes");
    const device = await q.deviceId();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await q.removeReceived(a.id);
    await q.removeReceived(b.id);

    expect(await q.get(a.id)).toBeNull();
    expect(await q.get(b.id)).toBeNull();
    expect(await q.get(keep.id)).toMatchObject({ id: keep.id, state: "saved" });
    expect((await q.list()).map((r) => r.id)).toEqual([keep.id]);
    expect(await q.getMeta("persist_asked")).toBe("yes");
    expect(await q.deviceId()).toBe(device);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("a report still on the phone (queued) or refused by the server (awaiting review) cannot be removed", async () => {
    const q = await openQueue();
    const queued = await q.save(sos);
    const refused = await q.save(sos);
    await q.markRequiresReview(refused.id, { rejected_at: RECEIVED, http_status: 400, error: "invalid_report", reason: "x" });
    await expect(q.removeReceived(queued.id)).rejects.toThrow(/not received/);
    await expect(q.removeReceived(refused.id)).rejects.toThrow(/not received/);
    await expect(q.removeReceived(queued.id)).rejects.toBeInstanceOf(NotRemovableError); // the page says "it changed", not "storage failed"
    expect(await q.get(queued.id)).not.toBeNull();
    expect(await q.get(refused.id)).toMatchObject({ rejection: { reason: "x" } });
  });

  it("a report already gone is a clear error, never a silent success", async () => {
    const q = await openQueue();
    await expect(q.removeReceived("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f789999")).rejects.toThrow(/not found/);
    await expect(q.removeReceived("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f789999")).rejects.toBeInstanceOf(NotRemovableError);
  });

  it("once removed, it stays removed after the page reopens", async () => {
    const q = await openQueue();
    const r = await q.save(sos);
    await q.apply(r.id, "gateway_receipt", RECEIVED);
    await q.removeReceived(r.id);
    q.close();
    expect(await (await openQueue()).get(r.id)).toBeNull();
  });
});

describe("meta and storage failure", () => {
  it("stores small values by key", async () => {
    const q = await openQueue();
    expect(await q.getMeta("last_sync")).toBeNull();
    await q.setMeta("last_sync", "2026-11-03T10:00:00.000Z");
    expect(await q.getMeta("last_sync")).toBe("2026-11-03T10:00:00.000Z");
  });
  it("throws QueueUnavailableError when IndexedDB does not exist, so the UI can say so", async () => {
    // @ts-expect-error simulate a browser with storage blocked
    globalThis.indexedDB = undefined;
    await expect(openQueue()).rejects.toBeInstanceOf(QueueUnavailableError);
  });
});
