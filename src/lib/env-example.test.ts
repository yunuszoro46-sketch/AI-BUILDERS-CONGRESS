import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// .env.example is the template a teammate copies to .env.local (README, "Run it"). T01's Done-when
// requires the VERIFIER_PIN= and GROQ_API_KEY= placeholders; CLAUDE.md requires placeholders only,
// never a real key. Review finding 1 (2 Nov 2026): the file had been emptied by a bad edit.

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
  it.each(["VERIFIER_PIN", "GROQ_API_KEY", "GROQ_MODEL", "DB_PATH"])("declares %s", (key) => {
    expect(assignments.has(key), `${key}= is missing`).toBe(true);
  });

  it("DB_PATH is an absolute placeholder, so the file's own comment is true (R11)", () => {
    expect(assignments.get("DB_PATH")?.startsWith("/")).toBe(true);
  });

  it("AI_PROVIDER is off by default, so a fresh install makes no AI calls and shows no pretend assessment", () => {
    expect(assignments.get("AI_PROVIDER")).toBe("off");
  });

  it("GROQ_API_KEY is empty (a real key must never be committed)", () => {
    expect(assignments.get("GROQ_API_KEY")).toBe("");
  });

  it("S1: the seed passwords are declared and empty (real ones go only in .env.local)", () => {
    expect(assignments.get("SEED_COORDINATOR_PASSWORD")).toBe("");
    expect(assignments.get("SEED_RESPONDER_PASSWORD")).toBe("");
    expect(text).toMatch(/ALLOWED_ORIGINS/);
  });

  it("VERIFIER_PIN is the documented placeholder, which the server refuses", () => {
    expect(assignments.get("VERIFIER_PIN")).toBe("change-me");
  });

  it("no value looks like a real secret", () => {
    for (const [key, value] of assignments) {
      expect(value.length, `${key} value is suspiciously long`).toBeLessThanOrEqual(40);
      expect(value, `${key} looks like a key`).not.toMatch(/^(gsk_|sk-|AKIA|ghp_|xox)/);
    }
  });

  it("explains the PIN rule and the DB_PATH rule", () => {
    expect(text).toMatch(/at least 8 characters/i);
    expect(text).toMatch(/change-me/);
    expect(text).toMatch(/absolute path/i);
  });
});
