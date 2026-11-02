import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb, SCHEMA_VERSION } from "@/lib/db";
import * as health from "./health/route";
import * as ready from "./ready/route";

// Liveness (/api/health) says the process answers; it never touches the database. Readiness (/api/ready) says
// the database can safely serve requests. A gateway that cannot reach its database must not report ready.

beforeEach(() => closeDb());
afterEach(() => { closeDb(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("GET /api/health (liveness)", () => {
  it("is 200 {status: ok} with no-store, even when the database cannot open", async () => {
    vi.stubEnv("DB_PATH", "/nonexistent-dir/never/gateway.db");
    const res = await health.GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "ok" });
  });
  it("other methods answer 405 with Allow", async () => {
    const res = await health.POST();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
  });
});

describe("GET /api/ready (readiness)", () => {
  it("is 200 {status: ready, schema_version} when the database opens and is the current schema", async () => {
    const res = await ready.GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "ready", schema_version: SCHEMA_VERSION });
  });
  it("is 503 when the database file cannot be opened, and leaks no path or message", async () => {
    vi.stubEnv("DB_PATH", "/nonexistent-dir/never/gateway.db");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await ready.GET();
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ status: "not_ready" });
    expect(text).not.toContain("nonexistent");
    expect(err).toHaveBeenCalledTimes(1);
    expect(String(err.mock.calls[0][0])).toBe("[quakeshield] /api/ready 503 QS_DB_OPEN");
  });
  it("is 503 for a database from another schema version, and leaves that file untouched", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-ready-"));
    const file = path.join(dir, "old.db");
    const old = new Database(file);
    old.exec("create table reports (id text primary key)");
    old.pragma("user_version = 2");
    old.close();
    const before = fs.readFileSync(file);
    vi.stubEnv("DB_PATH", file);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await ready.GET()).status).toBe(503);
    expect(Buffer.compare(before, fs.readFileSync(file))).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("is 503 if the schema version changes under an already-open database", async () => {
    getDb().pragma("user_version = 9");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await ready.GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: "not_ready" });
  });
  it("becomes ready again once a good database is available (no stuck failure)", async () => {
    vi.stubEnv("DB_PATH", "/nonexistent-dir/never/gateway.db");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await ready.GET()).status).toBe(503);
    vi.stubEnv("DB_PATH", ":memory:");
    expect((await ready.GET()).status).toBe(200);
  });
  it("other methods answer 405 with Allow", async () => {
    const res = await ready.PUT();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
  });
});
