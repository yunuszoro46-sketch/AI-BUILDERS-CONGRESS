import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// F-15. CLAUDE.md: the stack is pinned, do not upgrade without asking. "Pinned" means an exact
// version, not a range, so a fresh `npm install` cannot drift to a newer major.

const root = path.resolve(import.meta.dirname, "../..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));

// The stack list in CLAUDE.md, plus react and react-dom which Next.js 15 requires, plus
// @tailwindcss/postcss which is Tailwind's own PostCSS plugin.
const STACK = [
  "next",
  "react",
  "react-dom",
  "typescript",
  "tailwindcss",
  "@tailwindcss/postcss",
  "better-sqlite3",
  "maplibre-gl",
  "pmtiles",
  "idb",
  "@serwist/next",
  "serwist",
  "vitest",
];

const declared: Record<string, string> = { ...pkg.dependencies, ...pkg.devDependencies };
const EXACT = /^\d+\.\d+\.\d+$/;

describe("stack packages are pinned to an exact version", () => {
  it.each(STACK)("%s", (name) => {
    expect(declared[name], `${name} is missing from package.json`).toBeDefined();
    expect(declared[name], `${name} must be an exact version, not a range`).toMatch(EXACT);
  });

  it("no stack package uses ^, ~, >, < or x", () => {
    const loose = STACK.filter((n) => /[\^~><*x]/.test(declared[n] ?? ""));
    expect(loose).toEqual([]);
  });

  it("package-lock.json agrees with package.json for every stack package, so `npm ci` works", () => {
    const rootEntry = lock.packages[""];
    const lockDeclared: Record<string, string> = { ...rootEntry.dependencies, ...rootEntry.devDependencies };
    for (const name of STACK) expect(lockDeclared[name], name).toBe(declared[name]);
  });

  it("the installed version of every stack package is the pinned one", () => {
    for (const name of STACK) {
      const installed = JSON.parse(fs.readFileSync(path.join(root, "node_modules", name, "package.json"), "utf8")).version;
      expect(installed, name).toBe(declared[name]);
    }
  });
});
