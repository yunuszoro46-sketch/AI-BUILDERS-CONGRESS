import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// N5 (SPEC §0): AI code holds no authority. Nothing under src/lib/ai (any depth) may import the database or the modules
// that read or write authoritative state, by static import, dynamic import() or require, so it cannot verify, link, set
// priority, change missions or read sessions, whatever a model says. ESLint enforces the same while editing.

const DIR = import.meta.dirname;
const MODULES = "db|incidents|missions|access|reports|assessments|auto-assess|ops-http|people-store";
const FORBIDDEN = new RegExp(
  `(?:from\\s+|import\\s*\\(\\s*|require\\s*\\(\\s*)["'](?:@/lib/|(?:\\.\\./)+|\\./)(?:${MODULES})(?:\\.[jt]s)?["']|["']better-sqlite3["']`,
);
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [path.join(dir, e.name)] : []));

describe("AI boundary (N5)", () => {
  const files = walk(DIR);
  it("there is AI code to check, and the check catches each import form", () => {
    expect(files.length).toBeGreaterThan(0);
    for (const bad of ['import { getDb } from "../db";', 'await import("@/lib/incidents")', 'require("../../access")', 'from "./assessments.js"', 'import D from "better-sqlite3"']) {
      expect(bad).toMatch(FORBIDDEN);
    }
  });
  it.each(files.map((f) => [path.relative(DIR, f), f]))("%s imports nothing that reads or writes authoritative state", (_n, f) => {
    expect(fs.readFileSync(f, "utf8")).not.toMatch(FORBIDDEN);
  });
});
