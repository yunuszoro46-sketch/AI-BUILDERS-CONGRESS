import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/lib/db";
import { signedIn } from "../../__helpers__/session";
import { GET } from "./route";

// GET /api/ops/hazards (was the public /api/hazards, T01; coordinator-only since S3).
const get = (cookie?: string) => GET(new Request("http://localhost:3000/api/ops/hazards", { headers: cookie ? { cookie } : {} }));

beforeEach(() => closeDb());
afterEach(() => closeDb());

describe("GET /api/ops/hazards", () => {
  it("returns an empty hazard list with an as_of timestamp, for a coordinator", async () => {
    const res = await get(signedIn().cookie);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["as_of", "hazards", "server_time"]);
    expect(body.hazards).toEqual([]);
    expect(Number.isNaN(Date.parse(body.as_of))).toBe(false);
  });

  it("is never cached", async () => {
    expect((await get(signedIn().cookie)).headers.get("cache-control")).toBe("no-store");
  });

  it("no session: 401; a field responder: 403", async () => {
    expect((await get()).status).toBe(401);
    expect((await get(signedIn("field_responder").cookie)).status).toBe(403);
  });
});
