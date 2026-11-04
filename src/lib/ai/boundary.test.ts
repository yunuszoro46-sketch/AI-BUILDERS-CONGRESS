import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// N5 (SPEC §0): AI code holds no authority. Nothing under src/lib/ai may import the database or the modules that write
// authoritative state, so it cannot verify, link, set priority, change missions or read sessions, whatever a model
// says. (ESLint enforces the same rule while editing: eslint.config.mjs.)

const DIR = import.meta.dirname;
const FORBIDDEN = /from\s+["'](?:@\/lib\/|\.\.\/|\.\/)(db|incidents|missions|access|reports|people-store)["']|from\s+["']better-sqlite3["']/;

describe("AI boundary (N5)", () => {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  it("there is AI code to check", () => {
    expect(files.length).toBeGreaterThan(0);
  });
  it.each(files)("%s imports nothing that writes or reads authoritative state", (f) => {
    const text = fs.readFileSync(path.join(DIR, f), "utf8");
    expect(text).not.toMatch(FORBIDDEN);
  });
});
