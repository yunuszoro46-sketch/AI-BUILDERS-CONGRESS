import { describe, expect, it } from "vitest";
import { MAX_BODY_BYTES, readJsonBody } from "./http";

// F-6: the 16 KB cap must hold while the stream is read, with or without a Content-Length header.

function chunkedBody(total: number, chunk = 4096) {
  const state = { pulled: 0, cancelled: false };
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= total) return controller.close();
      const n = Math.min(chunk, total - sent);
      sent += n;
      state.pulled += n;
      controller.enqueue(new Uint8Array(n).fill(97)); // "a"
    },
    cancel() {
      state.cancelled = true;
    },
  });
  return { stream, state };
}

const post = (body: BodyInit) =>
  new Request("http://gateway.test/api/report", { method: "POST", body, duplex: "half" } as RequestInit);

describe("readJsonBody: byte cap while streaming", () => {
  it("stops reading and cancels the stream soon after 16 KB, however much the client keeps sending", async () => {
    const { stream, state } = chunkedBody(5 * 1024 * 1024);
    const res = await readJsonBody(post(stream));
    expect(res).toEqual({ ok: false, reason: "body: larger than 16 KB" });
    expect(state.pulled).toBeLessThan(MAX_BODY_BYTES + 64 * 1024); // far below the 5 MB on offer
    expect(state.cancelled).toBe(true);
  });

  it("accepts a body of exactly 16 KB", async () => {
    const text = '{"a":"' + "x".repeat(MAX_BODY_BYTES - 8) + '"}';
    expect(new TextEncoder().encode(text).length).toBe(MAX_BODY_BYTES);
    const res = await readJsonBody(post(text));
    expect(res.ok).toBe(true);
  });

  it("rejects a body of 16 KB plus one byte", async () => {
    const text = '{"a":"' + "x".repeat(MAX_BODY_BYTES - 7) + '"}';
    expect(new TextEncoder().encode(text).length).toBe(MAX_BODY_BYTES + 1);
    expect(await readJsonBody(post(text))).toEqual({ ok: false, reason: "body: larger than 16 KB" });
  });

  it("counts bytes, not characters: multi-byte text over the cap is rejected", async () => {
    const text = JSON.stringify({ note: "ক".repeat(6000) }); // 3 bytes each, about 18 KB
    expect(await readJsonBody(post(text))).toEqual({ ok: false, reason: "body: larger than 16 KB" });
  });

  it("joins a JSON body that arrives in many small chunks", async () => {
    const enc = new TextEncoder().encode(JSON.stringify({ hello: "world", n: [1, 2, 3] }));
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < enc.length; i += 3) c.enqueue(enc.slice(i, i + 3));
        c.close();
      },
    });
    expect(await readJsonBody(post(stream))).toEqual({ ok: true, value: { hello: "world", n: [1, 2, 3] } });
  });

  it("still reports an empty body and invalid JSON", async () => {
    expect(await readJsonBody(post(""))).toEqual({ ok: false, reason: "body: empty" });
    expect(await readJsonBody(new Request("http://gateway.test/x", { method: "POST" }))).toEqual({
      ok: false,
      reason: "body: empty",
    });
    expect(await readJsonBody(post("{nope"))).toEqual({ ok: false, reason: "body: not valid JSON" });
  });
});
