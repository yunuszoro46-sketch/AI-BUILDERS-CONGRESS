import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// .env.example is the template a teammate copies to .env.local (README, "Run it"). CLAUDE.md requires placeholders
// only, never a real key. Review finding 1 (2 Nov 2026): the file had been emptied by a bad edit.
// S3 (plan v7): VERIFIER_PIN is retired with the PIN routes; GROQ_* are removed (no Groq provider is planned).

const file = path.resolve(import.meta.dirname, "../../.env.example");
const text = fs.readFileSync(file, "utf8");
const assignments = new Map(
  text
    .split("\n")
    .filter((l) => l.trim() && !l.trim().startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()] as const;
    }),
);

describe(".env.example", () => {
  it.each(["DB_PATH", "AI_PROVIDER", "SEED_COORDINATOR_PASSWORD", "SEED_RESPONDER_PASSWORD"])("declares %s", (key) => {
    expect(assignments.has(key), `${key}= is missing`).toBe(true);
  });

  it.each(["VERIFIER_PIN", "GROQ_API_KEY", "GROQ_MODEL"])("no longer declares the retired %s", (key) => {
    expect(assignments.has(key)).toBe(false);
    expect(text).not.toContain(key);
  });

  it("DB_PATH is an absolute placeholder, so the file's own comment is true (R11)", () => {
    expect(assignments.get("DB_PATH")?.startsWith("/")).toBe(true);
  });

  it("AI_PROVIDER is off by default, so a fresh install makes no AI calls and shows no pretend assessment", () => {
    expect(assignments.get("AI_PROVIDER")).toBe("off");
  });

  it("S1: the seed passwords are declared and empty (real ones go only in .env.local)", () => {
    expect(assignments.get("SEED_COORDINATOR_PASSWORD")).toBe("");
    expect(assignments.get("SEED_RESPONDER_PASSWORD")).toBe("");
    expect(text).toMatch(/ALLOWED_ORIGINS/);
  });

  it("no value looks like a real secret", () => {
    for (const [key, value] of assignments) {
      expect(value.length, `${key} value is suspiciously long`).toBeLessThanOrEqual(40);
      expect(value, `${key} looks like a key`).not.toMatch(/^(gsk_|sk-|AKIA|ghp_|xox)/);
    }
  });

  it("explains the DB_PATH rule and the seed-password rule", () => {
    expect(text).toMatch(/absolute path/i);
    expect(text).toMatch(/at least 12 characters/i);
  });
});
