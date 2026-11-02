import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbError } from "./db";
import { GraphUnavailable } from "./graph-edges";
import { classifyError, errorCounts, resetErrorCounts, unavailable } from "./http";

// R7: an outage (storage, file system, the graph) and a programming defect both answer 503 {"error":"unavailable"}
// (the wire format is locked), but they are told apart in the log and in a counter, so a bug is not mistaken
// for an outage. Nothing but the route and a class or code is logged.

beforeEach(() => resetErrorCounts());
afterEach(() => vi.restoreAllMocks());

const sqliteError = () => {
  try { new Database(":memory:").prepare("select * from nope").get(); } catch (e) { return e; }
  throw new Error("expected a SQLite error");
};

describe("classifyError", () => {
  it("storage and environment problems are outages", () => {
    expect(classifyError(new DbError("QS_DB_OPEN", "x"))).toBe("outage");
    expect(classifyError(new DbError("QS_OLD_SCHEMA", "x"))).toBe("outage");
    expect(classifyError(new GraphUnavailable())).toBe("outage");
    for (const code of ["SQLITE_BUSY", "SQLITE_LOCKED", "SQLITE_IOERR", "SQLITE_IOERR_WRITE", "SQLITE_FULL", "SQLITE_CANTOPEN", "SQLITE_READONLY", "SQLITE_CORRUPT", "SQLITE_NOTADB"]) {
      expect(classifyError(Object.assign(new Error("x"), { code })), code).toBe("outage");
    }
    expect(classifyError(Object.assign(new Error("x"), { code: "ENOENT" }))).toBe("outage");
    expect(classifyError(Object.assign(new Error("x"), { code: "ENOSPC" }))).toBe("outage");
  });
  it("a mistake in our own SQL is a defect, not an outage (missing table or column, bad syntax, a constraint our code violated)", () => {
    expect(sqliteError()).toMatchObject({ code: "SQLITE_ERROR" });
    expect(classifyError(sqliteError())).toBe("defect");
    for (const code of ["SQLITE_ERROR", "SQLITE_CONSTRAINT", "SQLITE_CONSTRAINT_CHECK", "SQLITE_MISUSE", "SQLITE_RANGE", "SQLITE_SCHEMA"]) {
      expect(classifyError(Object.assign(new Error("x"), { code })), code).toBe("defect");
    }
  });
  it("programming mistakes are defects", () => {
    expect(classifyError(new TypeError("x is undefined"))).toBe("defect");
    expect(classifyError(new RangeError("x"))).toBe("defect");
    expect(classifyError(new ReferenceError("x"))).toBe("defect");
    expect(classifyError(new Error("plain"))).toBe("defect");
    expect(classifyError("a string was thrown")).toBe("defect");
    expect(classifyError(null)).toBe("defect");
    expect(classifyError(undefined)).toBe("defect");
  });
});

describe("unavailable()", () => {
  it("an outage logs exactly the old line", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    unavailable("/api/report", new DbError("QS_DB_OPEN", "cannot open /secret/path.db"));
    expect(err.mock.calls).toEqual([["[quakeshield] /api/report 503 QS_DB_OPEN"]]);
  });
  it("a defect logs DEFECT and the class name, with a running count", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    unavailable("/api/status/:id", new TypeError("boom"));
    unavailable("/api/status/:id", new TypeError("boom"));
    expect(err.mock.calls).toEqual([
      ["[quakeshield] /api/status/:id 503 DEFECT TypeError #1"],
      ["[quakeshield] /api/status/:id 503 DEFECT TypeError #2"],
    ]);
  });
  it("both answer the same public response: 503 {error: unavailable} with Retry-After", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const a = unavailable("/r", new DbError("QS_DB_OPEN", "x"));
    const b = unavailable("/r", new TypeError("x"));
    for (const res of [a, b]) {
      expect(res.status).toBe(503);
      expect(res.headers.get("retry-after")).toBe("1");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: "unavailable" });
    }
  });
  it("never puts the message, stack, SQL or a path in the log or the response", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const secret = new TypeError("SELECT * FROM reports WHERE pin='1234' at /home/younus/secret.ts:9");
    const res = unavailable("/api/x", secret);
    const logged = JSON.stringify(err.mock.calls);
    const body = await res.text();
    for (const leak of ["SELECT", "reports", "1234", "/home", "secret.ts", "at ", "stack"]) {
      expect(logged).not.toContain(leak);
      expect(body).not.toContain(leak);
    }
  });
  it("counts outages and defects separately", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    unavailable("/r", new DbError("QS_DB_OPEN", "x"));
    unavailable("/r", Object.assign(new Error("x"), { code: "SQLITE_BUSY" }));
    unavailable("/r", new TypeError("x"));
    unavailable("/r", sqliteError());
    expect(errorCounts()).toEqual({ outage: 2, defect: 2 });
    resetErrorCounts();
    expect(errorCounts()).toEqual({ outage: 0, defect: 0 });
  });
  it("a hostile error object (throwing getters) cannot break the handler", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const hostile = new Proxy({}, { get() { throw new Error("no"); } });
    expect(unavailable("/r", hostile).status).toBe(503);
    expect(errorCounts().defect).toBe(1);
    expect(err.mock.calls).toEqual([["[quakeshield] /r 503 DEFECT UNKNOWN #1"]]);
  });
});
