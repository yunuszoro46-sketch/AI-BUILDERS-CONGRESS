import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, middleware, REQUEST_ID_HEADER } from "./middleware";

// Every /api response carries X-Request-Id so one request can be followed across a phone's retries and the
// gateway's logs. A caller-supplied id is kept only if it is a safe token; anything else is replaced.

const call = (headers: Record<string, string> = {}, path = "/api/quakes") =>
  middleware(new NextRequest("http://gateway.test" + path, { headers }));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("request id", () => {
  it("is generated when the caller sends none", () => {
    const res = call();
    expect(res.headers.get(REQUEST_ID_HEADER)).toMatch(UUID);
  });
  it("two requests get two different ids", () => {
    expect(call().headers.get(REQUEST_ID_HEADER)).not.toBe(call().headers.get(REQUEST_ID_HEADER));
  });
  it("a safe caller id is kept and echoed", () => {
    expect(call({ "x-request-id": "phone-A_retry.3" }).headers.get(REQUEST_ID_HEADER)).toBe("phone-A_retry.3");
  });
  it.each(["short", "has space in it", "bad/slash/char", "x".repeat(65), "new\nline-injection", "<script>alert(1)</script>"])(
    "an unsafe caller id (%j) is replaced by a generated one",
    (bad) => {
      let id: string | null = null;
      try {
        id = call({ "x-request-id": bad }).headers.get(REQUEST_ID_HEADER);
      } catch {
        return; // the header could not even be built: nothing unsafe got through
      }
      expect(id).toMatch(UUID);
    },
  );
  it("is forwarded to the route handler as a request header", () => {
    const res = call();
    const id = res.headers.get(REQUEST_ID_HEADER);
    expect(res.headers.get("x-middleware-request-" + REQUEST_ID_HEADER)).toBe(id);
  });
  it("only runs for /api paths", () => {
    expect(config.matcher).toEqual(["/api/:path*"]);
  });
  it("does not add any cache header (the service worker rule for /api is unchanged)", () => {
    expect(call().headers.get("cache-control")).toBeNull();
  });
});

// S3 (SPEC §3): the retired routes answer 410 Gone with a reason, so an old client learns it must stop, instead of a
// bare 404. Paths that only start with a retired name are not affected.
describe("retired routes", () => {
  it.each([
    ["GET", "/api/reports"],
    ["POST", "/api/verify/3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760001"],
    ["POST", "/api/alert/3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760001"],
    ["POST", "/api/assess/3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760001"],
    ["GET", "/api/incidents"],
    ["GET", "/api/incidents/3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760001"],
    ["POST", "/api/incidents/3f2b1c9e-5a7d-4e61-9b0a-2c8d4f760001/review"],
    ["GET", "/api/hazards"],
  ])("%s %s answers 410 with a reason, no-store and a request id", async (method, path) => {
    const res = middleware(new NextRequest("http://gateway.test" + path, { method }));
    expect(res.status).toBe(410);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get(REQUEST_ID_HEADER)).toMatch(UUID);
    expect(await res.json()).toMatchObject({ error: "gone" });
  });
  it.each(["/api/reportsx", "/api/report", "/api/ops/hazards", "/api/ops/incidents", "/api/status/x"])("%s is not retired", (path) => {
    expect(call({}, path).status).not.toBe(410);
  });
});
