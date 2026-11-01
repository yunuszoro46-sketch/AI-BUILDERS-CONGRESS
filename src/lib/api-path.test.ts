import { describe, expect, it } from "vitest";
import { isApiPath } from "./api-path";

// F-2 / invariant 5: the service worker must never cache /api/*. isApiPath decides which requests
// the worker sends to the network only.

const u = (path: string) => new URL(path, "http://gateway.test");

describe("isApiPath", () => {
  it.each(["/api", "/api/", "/api/x", "/api/report", "/api/status/3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a01", "/api/verify/x/y"])(
    "%s is an API path",
    (path) => expect(isApiPath(u(path))).toBe(true),
  );

  it("ignores the query string and the hash", () => {
    expect(isApiPath(u("/api?x=1"))).toBe(true);
    expect(isApiPath(u("/api/hazards?x=1#top"))).toBe(true);
  });

  it.each(["/", "/apix", "/api-docs", "/apis/x", "/sos", "/map/ward.pmtiles", "/_next/static/chunks/api/x.js", "/x/api/y"])(
    "%s is not an API path",
    (path) => expect(isApiPath(u(path))).toBe(false),
  );
});
