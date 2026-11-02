import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb } from "@/lib/db";
import { resetErrorCounts, errorCounts } from "@/lib/http";

// R7 through a real route: a bug inside a handler is still a public 503, but the log says DEFECT.
vi.mock("@/lib/reports", async (orig) => ({
  ...(await orig<typeof import("@/lib/reports")>()),
  getStatus: () => { throw new TypeError("secret /home/x SELECT * from reports"); },
}));
import { GET as getStatus } from "./status/[id]/route";

beforeEach(() => { closeDb(); resetErrorCounts(); });
afterEach(() => { closeDb(); vi.restoreAllMocks(); });

describe("a bug inside a route", () => {
  it("answers the locked 503 body, logs DEFECT without the message, and is counted as a defect", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const res = await getStatus(new Request(`http://g.test/api/status/${id}`), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(err.mock.calls).toEqual([["[quakeshield] /api/status/:id 503 DEFECT TypeError #1"]]);
    expect(errorCounts()).toEqual({ outage: 0, defect: 1 });
  });
});
