import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/hazards (T01 stub)", () => {
  it("returns an empty hazard list with an as_of timestamp", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["as_of", "hazards", "server_time"]);
    expect(body.hazards).toEqual([]);
    expect(Number.isNaN(Date.parse(body.as_of))).toBe(false);
  });

  it("is never cached", async () => {
    const res = await GET();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
