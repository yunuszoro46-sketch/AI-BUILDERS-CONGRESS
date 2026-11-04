import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deliveryStatus, openQueue, type NewReport, type Queue } from "./queue";
import { createSync, startSyncLoop, type GatewayFetch } from "./sync";

// T07 logic half. A fake gateway answers like the real one (plan section 4). Nothing here touches a network.

const sos: NewReport = { kind: "sos", lat: 23.77, lon: 90.366, accuracy_m: 10, location_source: "gnss", people: "1", situation: "unknown", lang: "bn", app_version: "0.1.0" };
const hazard: NewReport = { kind: "hazard", lat: 23.77, lon: 90.366, accuracy_m: 10, location_source: "gnss", hazard_type: "blocked", edge_id: "1-2-0", lang: "en", app_version: "0.1.0" };

type Row = { kind: string; state: string; locate?: string | null };
function fakeGateway(opts: { down?: boolean } = {}) {
  const rows = new Map<string, Row>();
  const posts: { id: string; body: string }[] = [];
  const state = { down: !!opts.down, node: "gateway", statusCalls: 0 };
  const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const fetchFn: GatewayFetch = async (path, init) => {
    if (state.down) throw new TypeError("network down");
    const url = new URL(path, "http://gw");
    if (init?.method === "POST" && url.pathname === "/api/report") {
      const body = String(init.body);
      const r = JSON.parse(body);
      posts.push({ id: r.id, body });
      if (!rows.has(r.id)) rows.set(r.id, { kind: r.kind, state: "received" });
      return j({ node: state.node, id: r.id, state: "received", received_at: "2026-11-03T10:00:05.000Z" });
    }
    const m = url.pathname.match(/^\/api\/status\/(.+)$/);
    if (m) {
      state.statusCalls++;
      const row = rows.get(m[1]);
      if (!row) return j({ error: "not found" }, 404);
      return j({ node: state.node, id: m[1], kind: row.kind, state: row.state, received_at: "2026-11-03T10:00:05.000Z", locate_requested_at: row.locate ?? null, server_time: "2026-11-03T10:00:09.000Z" });
    }
    return j({ error: "nope" }, 404);
  };
  return { fetchFn, rows, posts, state };
}

let q: Queue;
const t0 = () => new Date("2026-11-03T10:00:10.000Z");
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  q = await openQueue();
});
afterEach(() => vi.useRealTimers());

describe("step 1: send saved reports (invariants 1, 2, 4)", () => {
  it("3 saved reports all turn gateway, with received_at from the receipt", async () => {
    const gw = fakeGateway();
    const ids = [(await q.save(sos)).id, (await q.save(sos)).id, (await q.save(hazard)).id];
    const res = await createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 })();
    for (const id of ids) {
      const r = await q.get(id);
      expect(r?.state).toBe("gateway");
      expect(r?.received_at).toBe("2026-11-03T10:00:05.000Z");
    }
    expect(res.reachable).toBe(true);
    expect(res.sent).toBe(3);
  });
  it("never sends state, received_at or an unknown field", async () => {
    const gw = fakeGateway();
    await q.save(sos);
    await createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 })();
    const sent = JSON.parse(gw.posts[0].body);
    expect(sent.state).toBeUndefined();
    expect(sent.received_at).toBeUndefined();
    expect(sent.kind).toBe("sos");
  });
  it("an SOS sends its name, blood_group and age; a hazard sends none", async () => {
    const gw = fakeGateway();
    await q.save({ ...sos, name: "Rahim Uddin", blood_group: "O+", age: 34 });
    await q.save(hazard);
    await createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 })();
    const bodies = gw.posts.map((p) => JSON.parse(p.body));
    const s1 = bodies.find((b) => b.kind === "sos");
    const h1 = bodies.find((b) => b.kind === "hazard");
    expect(s1).toMatchObject({ name: "Rahim Uddin", blood_group: "O+", age: 34 });
    expect(h1.name).toBeUndefined();
    expect(h1.blood_group).toBeUndefined();
    expect(h1.age).toBeUndefined();
  });
  it("a retry is the same POST: same id, byte-identical body", async () => {
    const gw = fakeGateway({ down: true });
    const r = await q.save(sos);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync(); // fails, nothing recorded as posted
    gw.state.down = false;
    gw.state.node = "captive"; // reaches something, but not the gateway
    await sync();
    gw.state.node = "gateway";
    await sync();
    expect(gw.posts.length).toBe(2);
    expect(gw.posts[0].body).toBe(gw.posts[1].body);
    expect(gw.posts[0].id).toBe(r.id);
  });
  it("network failure changes nothing and reports not reachable", async () => {
    const gw = fakeGateway({ down: true });
    const r = await q.save(sos);
    const res = await createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 })();
    expect((await q.get(r.id))?.state).toBe("saved");
    expect(res.reachable).toBe(false);
    expect(await q.getMeta("gateway_last_seen")).toBeNull();
  });
  it("a 200 from something that is not the gateway (node != gateway) does not set gateway", async () => {
    const gw = fakeGateway();
    gw.state.node = "captive-portal";
    const r = await q.save(sos);
    await createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 })();
    expect((await q.get(r.id))?.state).toBe("saved");
    expect(await q.getMeta("gateway_last_seen")).toBeNull();
  });
  it("an HTML 200, a 500, a wrong id and a wrong state all leave the report saved", async () => {
    const r = await q.save(sos);
    const cases: GatewayFetch[] = [
      async () => new Response("<html>login</html>", { status: 200 }),
      async () => new Response("{}", { status: 500 }),
      async () => new Response(JSON.stringify({ node: "gateway", id: "00000000-0000-4000-8000-000000000000", state: "received", received_at: "2026-11-03T10:00:05.000Z" }), { status: 200 }),
      async () => new Response(JSON.stringify({ node: "gateway", id: r.id, state: "cleared", received_at: "2026-11-03T10:00:05.000Z" }), { status: 200 }),
      async () => new Response(JSON.stringify({ node: "gateway", id: r.id, state: "received", received_at: "tomorrow-ish" }), { status: 200 }),
    ];
    for (const f of cases) {
      await createSync({ queue: q, gatewayFetch: f, now: t0 })();
      expect((await q.get(r.id))?.state).toBe("saved");
    }
  });
  it("one report failing does not stop the others", async () => {
    const gw = fakeGateway();
    const a = await q.save(sos);
    const b = await q.save(sos);
    const flaky: GatewayFetch = async (p, i) => {
      if (i?.method === "POST" && String(i.body).includes(a.id)) throw new TypeError("boom");
      return gw.fetchFn(p, i);
    };
    await createSync({ queue: q, gatewayFetch: flaky, now: t0 })();
    expect((await q.get(a.id))?.state).toBe("saved");
    expect((await q.get(b.id))?.state).toBe("gateway");
  });
});

describe("a gateway that answers 503 is not hammered", () => {
  it("stops sending after two 503s in a run, and every report stays saved", async () => {
    const calls: string[] = [];
    const sick: GatewayFetch = async (p, i) => {
      calls.push(`${i?.method ?? "GET"} ${p}`);
      return new Response(JSON.stringify({ error: "unavailable" }), { status: 503, headers: { "Retry-After": "1" } });
    };
    for (let i = 0; i < 6; i++) await q.save(sos);
    const res = await createSync({ queue: q, gatewayFetch: sick, now: t0 })();
    expect(calls.length).toBe(2); // not 6 posts, a status poll and a hazards call
    expect(res.reachable).toBe(false);
    expect((await q.listSaved()).length).toBe(6);
  });
  it("one 503 among good answers does not stop the run", async () => {
    const gw = fakeGateway();
    const a = await q.save(sos);
    const b = await q.save(sos);
    const flaky: GatewayFetch = async (p, i) =>
      i?.method === "POST" && String(i.body).includes(a.id) ? new Response("{}", { status: 503 }) : gw.fetchFn(p, i);
    await createSync({ queue: q, gatewayFetch: flaky, now: t0 })();
    expect((await q.get(a.id))?.state).toBe("saved");
    expect((await q.get(b.id))?.state).toBe("gateway");
  });
  it("a 400 still does not count as the gateway being down", async () => {
    const gw = fakeGateway();
    const r = await q.save(sos);
    const later = await q.save(sos);
    const rejects: GatewayFetch = async (p, i) =>
      i?.method === "POST" && String(i.body).includes(r.id) ? new Response(JSON.stringify({ error: "invalid_report", reason: "edge_id: x" }), { status: 400 }) : gw.fetchFn(p, i);
    const res = await createSync({ queue: q, gatewayFetch: rejects, now: t0 })();
    expect(res.errors.some((e) => e.includes(r.id))).toBe(true);
    expect((await q.get(later.id))?.state).toBe("gateway"); // the run went on after the 400
    expect(res.reachable).toBe(true);
  });
});

describe("a busy server (429) is not a refusal (S7)", () => {
  it("a 429 leaves the report saved and pending, and the next run delivers it", async () => {
    const gw = fakeGateway();
    const r = await q.save(sos);
    let busy = true;
    const fetchFn: GatewayFetch = async (path, init) =>
      busy && path === "/api/report" ? new Response(JSON.stringify({ error: "rate_limited", reason: "try later" }), { status: 429, headers: { "content-type": "application/json" } }) : gw.fetchFn(path, init);
    const sync = createSync({ queue: q, gatewayFetch: fetchFn, now: t0 });
    await sync();
    const after = await q.get(r.id);
    expect(after?.state).toBe("saved");
    expect(deliveryStatus(after!)).toBe("pending");
    busy = false;
    await sync();
    expect((await q.get(r.id))?.state).toBe("gateway");
  });
});

describe("permanent rejection (decision D1): 400 and 422 stop automatic delivery, nothing is lost", () => {
  // A gateway rejection body: the gateway's own {error, reason} shape.
  const reject = (status: number, reason = "edge_id: not an edge of the ward graph") =>
    new Response(JSON.stringify({ error: "invalid_report", reason }), { status, headers: { "content-type": "application/json" } });
  // Answers report POSTs with `onPost`; any other call gets a 404 (no status, no hazards).
  const postOnly = (onPost: () => Response): GatewayFetch => async (_p, i) => (i?.method === "POST" ? onPost() : new Response("{}", { status: 404 }));
  // Records every report POST body, then passes the call to `inner`.
  const recording = (inner: GatewayFetch, posts: string[]): GatewayFetch => async (p, i) => {
    if (i?.method === "POST") posts.push(String(i.body));
    return inner(p, i);
  };
  // A gateway that rejects every report POST but answers everything else normally.
  const rejecting = (gw: ReturnType<typeof fakeGateway>, status: number, posts: string[] = []): GatewayFetch => async (p, i) => {
    if (i?.method === "POST") { posts.push(String(i.body)); return reject(status); }
    return gw.fetchFn(p, i);
  };

  it("a 400 marks the report requires_review: state stays saved, payload and id unchanged, reason kept", async () => {
    const r = await q.save(hazard);
    await createSync({ queue: q, gatewayFetch: rejecting(fakeGateway(), 400), now: t0 })();
    const after = (await q.get(r.id))!;
    expect(after.state).toBe("saved");
    expect(deliveryStatus(after)).toBe("requires_review");
    expect(after.rejection).toEqual({ rejected_at: "2026-11-03T10:00:10.000Z", http_status: 400, error: "invalid_report", reason: "edge_id: not an edge of the ward graph" });
    const { rejection: _r, ...payload } = after;
    void _r;
    expect(payload).toEqual(r);
  });
  it("a 422 is terminal too", async () => {
    const r = await q.save(sos);
    await createSync({ queue: q, gatewayFetch: rejecting(fakeGateway(), 422), now: t0 })();
    expect(deliveryStatus((await q.get(r.id))!)).toBe("requires_review");
  });
  it("a rejected report is left out of the next automatic syncs: one POST in five runs, no hammering", async () => {
    const posts: string[] = [];
    const r = await q.save(sos);
    const sync = createSync({ queue: q, gatewayFetch: rejecting(fakeGateway(), 400, posts), now: t0 });
    for (let i = 0; i < 5; i++) await sync();
    expect(posts).toHaveLength(1);
    expect((await q.listPending()).map((x) => x.id)).not.toContain(r.id);
  });
  it("one rejected report does not block the others", async () => {
    const gw = fakeGateway();
    const bad = await q.save(hazard);
    const good = await q.save(sos);
    const f: GatewayFetch = async (p, i) => (i?.method === "POST" && String(i.body).includes(bad.id) ? reject(400) : gw.fetchFn(p, i));
    await createSync({ queue: q, gatewayFetch: f, now: t0 })();
    expect(deliveryStatus((await q.get(bad.id))!)).toBe("requires_review");
    expect((await q.get(good.id))!.state).toBe("gateway");
  });
  it.each([500, 502, 503])("an HTTP %i is not a rejection: the report stays pending and is sent again next run", async (status) => {
    const gw = fakeGateway();
    const r = await q.save(sos);
    const sick: GatewayFetch = async () => new Response(JSON.stringify({ error: "unavailable" }), { status });
    await createSync({ queue: q, gatewayFetch: sick, now: t0 })();
    expect(deliveryStatus((await q.get(r.id))!)).toBe("pending");
    await createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 })();
    expect((await q.get(r.id))!.state).toBe("gateway");
  });
  it.each([401, 404, 405, 409, 413, 429])("an HTTP %i with the gateway's error body is not terminal: only 400 and 422 are", async (status) => {
    const r = await q.save(sos);
    await createSync({ queue: q, gatewayFetch: postOnly(() => reject(status)), now: t0 })();
    expect(deliveryStatus((await q.get(r.id))!)).toBe("pending");
  });
  it("a network failure is not a rejection either", async () => {
    const r = await q.save(sos);
    await createSync({ queue: q, gatewayFetch: async () => { throw new TypeError("down"); }, now: t0 })();
    expect(deliveryStatus((await q.get(r.id))!)).toBe("pending");
  });
  it("a timeout is not a rejection: pending, and sent once the gateway answers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const r = await q.save(sos);
    const hang: GatewayFetch = (_p, i) => new Promise((_resolve, abortWith) => i?.signal?.addEventListener("abort", () => abortWith(new Error("aborted"))));
    const p = createSync({ queue: q, gatewayFetch: hang, now: t0 })();
    let done = false;
    void p.then(() => (done = true));
    for (let i = 0; i < 10 && !done; i++) { await vi.advanceTimersByTimeAsync(5000); await new Promise((res) => setImmediate(res)); }
    await p;
    vi.useRealTimers();
    expect(deliveryStatus((await q.get(r.id))!)).toBe("pending");
    await createSync({ queue: q, gatewayFetch: fakeGateway().fetchFn, now: t0 })();
    expect((await q.get(r.id))!.state).toBe("gateway");
  });
  it("a 400 that is not the gateway's own error body (a captive portal page) is not treated as a rejection", async () => {
    const r = await q.save(sos);
    for (const body of ["<html>login</html>", "", JSON.stringify({ message: "nope" }), JSON.stringify(["invalid_report"])]) {
      await createSync({ queue: q, gatewayFetch: postOnly(() => new Response(body, { status: 400 })), now: t0 })();
      expect(deliveryStatus((await q.get(r.id))!), body).toBe("pending");
    }
  });
  it("a rejected SOS is never deleted: it is still listed, visible after reopening, and keeps its reason", async () => {
    const r = await q.save(sos);
    await createSync({ queue: q, gatewayFetch: rejecting(fakeGateway(), 400), now: t0 })();
    q.close();
    q = await openQueue();
    const listed = (await q.list()).find((x) => x.id === r.id)!;
    expect(listed).toBeDefined();
    expect(deliveryStatus(listed)).toBe("requires_review");
    expect(listed.rejection?.reason).toContain("edge_id");
  });
  it("an explicit retry after review sends the same id and a byte-identical body, then automatic delivery resumes", async () => {
    const posts: string[] = [];
    const gw = fakeGateway();
    const r = await q.save(sos);
    await createSync({ queue: q, gatewayFetch: rejecting(gw, 400, posts), now: t0 })();
    await q.retryAfterReview(r.id, "2026-11-03T10:05:00.000Z");
    expect(deliveryStatus((await q.get(r.id))!)).toBe("pending");
    const okPosts: string[] = [];
    await createSync({ queue: q, gatewayFetch: recording(gw.fetchFn, okPosts), now: t0 })();
    expect(okPosts).toEqual(posts); // same bytes, same id
    expect(JSON.parse(okPosts[0]).id).toBe(r.id);
    const after = (await q.get(r.id))!;
    expect(after.state).toBe("gateway");
    expect(deliveryStatus(after)).toBe("at_gateway");
    // The earlier rejection is kept for review, not erased.
    expect(after.past_rejections).toEqual([expect.objectContaining({ http_status: 400, error: "invalid_report" })]);
  });
  it("the rejection bookkeeping never goes out on the wire", async () => {
    const posts: string[] = [];
    const gw = fakeGateway();
    const r = await q.save(sos);
    await createSync({ queue: q, gatewayFetch: rejecting(gw, 400), now: t0 })();
    await q.retryAfterReview(r.id, "2026-11-03T10:05:00.000Z");
    await createSync({ queue: q, gatewayFetch: recording(gw.fetchFn, posts), now: t0 })();
    for (const k of ["rejection", "past_rejections", "state", "received_at"]) expect(JSON.parse(posts[0])[k]).toBeUndefined();
  });
  it("a very long or odd reason is stored safely (bounded string, non-strings dropped)", async () => {
    const a = await q.save(sos);
    await createSync({ queue: q, gatewayFetch: postOnly(() => reject(400, "x".repeat(5000))), now: t0 })();
    expect([...(await q.get(a.id))!.rejection!.reason!].length).toBeLessThanOrEqual(200);
    const b = await q.save(sos);
    await createSync({ queue: q, gatewayFetch: postOnly(() => new Response(JSON.stringify({ error: "invalid_report", reason: { x: 1 } }), { status: 400 })), now: t0 })();
    expect((await q.get(b.id))!.rejection).toMatchObject({ http_status: 400, error: "invalid_report", reason: null });
  });
});

describe("step 2: status of reports already at the gateway", () => {
  it("an SOS acknowledged by a verifier turns acknowledged; a hazard goes confirmed then cleared", async () => {
    const gw = fakeGateway();
    const s = await q.save(sos);
    const h = await q.save(hazard);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync();
    gw.rows.get(s.id)!.state = "acknowledged";
    gw.rows.get(h.id)!.state = "confirmed";
    await sync();
    expect((await q.get(s.id))?.state).toBe("acknowledged");
    expect((await q.get(h.id))?.state).toBe("confirmed");
    gw.rows.get(h.id)!.state = "cleared";
    await sync();
    expect((await q.get(h.id))?.state).toBe("cleared");
  });
  it("a hazard dismissed straight from received goes gateway to cleared", async () => {
    const gw = fakeGateway();
    const h = await q.save(hazard);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync();
    gw.rows.get(h.id)!.state = "cleared";
    await sync();
    expect((await q.get(h.id))?.state).toBe("cleared");
  });
  it("a stale or backwards answer is ignored (invariant 2)", async () => {
    const gw = fakeGateway();
    const s = await q.save(sos);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync();
    gw.rows.get(s.id)!.state = "acknowledged";
    await sync();
    gw.rows.get(s.id)!.state = "received";
    await sync();
    expect((await q.get(s.id))?.state).toBe("acknowledged");
  });
  it("a gateway that says a different kind or does not know the id changes nothing", async () => {
    const gw = fakeGateway();
    const s = await q.save(sos);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync();
    gw.rows.get(s.id)!.kind = "hazard";
    gw.rows.get(s.id)!.state = "confirmed";
    await sync();
    expect((await q.get(s.id))?.state).toBe("gateway");
    // Wrong kind but a state this SOS could legally take: still refused.
    gw.rows.get(s.id)!.state = "acknowledged";
    await sync();
    expect((await q.get(s.id))?.state).toBe("gateway");
    gw.rows.delete(s.id);
    await sync();
    expect((await q.get(s.id))?.state).toBe("gateway");
  });
  it("does not poll reports that are still saved or finished (a cleared hazard)", async () => {
    const gw = fakeGateway();
    await q.save(sos);
    const h = await q.save(hazard);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync();
    gw.rows.get(h.id)!.state = "cleared";
    await sync();
    expect((await q.get(h.id))?.state).toBe("cleared");
    gw.state.statusCalls = 0;
    // Only the SOS (still gateway) is asked about now; the cleared hazard is not.
    await sync();
    expect(gw.state.statusCalls).toBe(1);
  });
  it("keeps asking about an acknowledged SOS, because a responder can still ask it to make a sound (T17)", async () => {
    const gw = fakeGateway();
    const s = await q.save(sos);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync();
    gw.rows.get(s.id)!.state = "acknowledged";
    await sync();
    gw.rows.get(s.id)!.locate = "2026-11-03T10:07:00.000Z";
    await sync();
    expect((await q.get(s.id))?.state).toBe("acknowledged");
    expect((await q.pendingLocate()).map((r) => r.id)).toEqual([s.id]);
  });
  it("a locate request in the status answer is stored, once; Stop is not undone by the next sync", async () => {
    const gw = fakeGateway();
    const s = await q.save(sos);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync();
    gw.rows.get(s.id)!.locate = "2026-11-03T10:07:00.000Z";
    await sync();
    expect((await q.get(s.id))?.locate_requested_at).toBe("2026-11-03T10:07:00.000Z");
    await q.stopLocate(s.id, "2026-11-03T10:08:00.000Z");
    await sync();
    await sync();
    expect(await q.pendingLocate()).toEqual([]);
  });
  it("a malformed locate time is ignored", async () => {
    const gw = fakeGateway();
    const s = await q.save(sos);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync();
    gw.rows.get(s.id)!.locate = "soon";
    await sync();
    expect((await q.get(s.id))?.locate_requested_at ?? null).toBeNull();
  });
  it("only a status answer from the gateway for this SOS can start it (wrong node or id is ignored)", async () => {
    const s = await q.save(sos);
    await createSync({ queue: q, gatewayFetch: fakeGateway().fetchFn, now: t0 })(); // gets it to gateway state
    const fake: GatewayFetch = async (p) =>
      p.startsWith("/api/status/")
        ? new Response(JSON.stringify({ node: "captive", id: s.id, kind: "sos", state: "received", locate_requested_at: "2026-11-03T10:07:00.000Z" }), { status: 200 })
        : new Response("{}", { status: 404 });
    await createSync({ queue: q, gatewayFetch: fake, now: t0 })();
    expect(await q.pendingLocate()).toEqual([]);
  });
});

describe("no public hazard list (S3 retired GET /api/hazards; S7 removed the pull)", () => {
  it("a sync run never asks for the hazard list", async () => {
    const asked: string[] = [];
    const gw = fakeGateway();
    await q.save(sos);
    await createSync({ queue: q, gatewayFetch: (path, init) => { asked.push(path); return gw.fetchFn(path, init); }, now: t0 })();
    expect(asked.some((p) => p.startsWith("/api/report"))).toBe(true);
    expect(asked.filter((p) => p.includes("hazards"))).toEqual([]);
  });
});

describe("removed from this phone while a sync runs (S7.1)", () => {
  it("a status answer for a report removed meanwhile changes nothing and brings nothing back", async () => {
    const gw = fakeGateway();
    const r = await q.save(sos);
    const other = await q.save(sos);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync(); // both received
    gw.rows.get(r.id)!.state = "acknowledged";
    gw.rows.get(other.id)!.state = "acknowledged";
    // The citizen removes r after the run has listed it but before its answer is applied.
    const racing: GatewayFetch = async (path, init) => {
      if (path === `/api/status/${r.id}`) await q.removeReceived(r.id);
      return gw.fetchFn(path, init);
    };
    await createSync({ queue: q, gatewayFetch: racing, now: t0 })();
    expect(await q.get(r.id)).toBeNull();
    expect((await q.get(other.id))?.state).toBe("acknowledged");
    expect((await q.list()).map((x) => x.id)).toEqual([other.id]);
  });
});

describe("freshness", () => {
  it("gateway off: chips unchanged and the strip keeps the last-seen time", async () => {
    const gw = fakeGateway();
    const r = await q.save(sos);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    await sync();
    gw.state.down = true;
    await createSync({ queue: q, gatewayFetch: gw.fetchFn, now: () => new Date("2026-11-03T10:30:00.000Z") })();
    expect((await q.get(r.id))?.state).toBe("gateway");
    expect(await q.getMeta("gateway_last_seen")).toBe("2026-11-03T10:00:10.000Z");
  });
});

describe("one at a time, and a 5 second timeout", () => {
  it("two sync() calls at once share one run", async () => {
    const gw = fakeGateway();
    await q.save(sos);
    const sync = createSync({ queue: q, gatewayFetch: gw.fetchFn, now: t0 });
    const [a, b] = await Promise.all([sync(), sync()]);
    expect(a).toBe(b);
    expect(gw.posts.length).toBe(1);
  });
  it("a gateway that never answers is abandoned: 5 seconds per call, and the run stops after two failures in a row", async () => {
    // Only setTimeout is faked: fake-indexeddb schedules its work with setImmediate.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const r = await q.save(sos);
    const hang: GatewayFetch = (_p, i) => new Promise((_res, rej) => i?.signal?.addEventListener("abort", () => rej(new Error("aborted"))));
    const p = createSync({ queue: q, gatewayFetch: hang, now: t0 })();
    // Each hung call needs its own 5 s; the next call is only started after real IndexedDB work finishes.
    let done = false;
    void p.then(() => (done = true));
    for (let i = 0; i < 10 && !done; i++) {
      await vi.advanceTimersByTimeAsync(5000);
      await new Promise((r) => setImmediate(r));
    }
    const res = await p;
    expect(res.reachable).toBe(false);
    expect((await q.get(r.id))?.state).toBe("saved");
  });
});

describe("the loop: on load, on save, on focus, 5 s when reachable, 30 s when not, never while hidden", () => {
  function env() {
    const e = { hidden: false, focus: [] as (() => void)[], visible: [] as (() => void)[] };
    return {
      state: e,
      env: {
        isHidden: () => e.hidden,
        onFocus: (cb: () => void) => { e.focus.push(cb); return () => {}; },
        onVisible: (cb: () => void) => { e.visible.push(cb); return () => {}; },
      },
    };
  }
  const ok = { sent: 0, received: 0, updated: 0, reachable: true, errors: [] };
  const down = { ...ok, reachable: false };

  it("runs at once, then every 5 s while reachable", async () => {
    vi.useFakeTimers();
    const sync = vi.fn(async () => ok);
    const loop = startSyncLoop({ sync, ...env() });
    await vi.advanceTimersByTimeAsync(0);
    expect(sync).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sync).toHaveBeenCalledTimes(2);
    loop.stop();
  });
  it("backs off to 30 s when the gateway is not reachable", async () => {
    vi.useFakeTimers();
    const sync = vi.fn(async () => down);
    const loop = startSyncLoop({ sync, ...env() });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(sync).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync).toHaveBeenCalledTimes(2);
    loop.stop();
  });
  it("never syncs while the tab is hidden, and syncs when it becomes visible again", async () => {
    vi.useFakeTimers();
    const sync = vi.fn(async () => ok);
    const e = env();
    e.state.hidden = true;
    const loop = startSyncLoop({ sync, ...e });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sync).not.toHaveBeenCalled();
    e.state.hidden = false;
    e.state.visible.forEach((cb) => cb());
    await vi.advanceTimersByTimeAsync(0);
    expect(sync).toHaveBeenCalledTimes(1);
    loop.stop();
  });
  it("kick() (after a save) and focus run it now; stop() ends it", async () => {
    vi.useFakeTimers();
    const sync = vi.fn(async () => ok);
    const e = env();
    const loop = startSyncLoop({ sync, ...e });
    await vi.advanceTimersByTimeAsync(0);
    loop.kick();
    await vi.advanceTimersByTimeAsync(0);
    e.state.focus.forEach((cb) => cb());
    await vi.advanceTimersByTimeAsync(0);
    expect(sync).toHaveBeenCalledTimes(3);
    loop.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sync).toHaveBeenCalledTimes(3);
  });
  it("a sync that throws does not kill the loop", async () => {
    vi.useFakeTimers();
    const sync = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue(ok);
    const loop = startSyncLoop({ sync, ...env() });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sync.mock.calls.length).toBeGreaterThanOrEqual(2);
    loop.stop();
  });
});
