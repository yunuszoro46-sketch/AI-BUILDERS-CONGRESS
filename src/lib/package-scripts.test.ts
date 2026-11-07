import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// CLAUDE.md says npm test must be green before every commit; the review asked for one command
// that runs every automated check in the order a commit should pass them.
const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../package.json"), "utf8"));

describe("package.json scripts", () => {
  it("check runs type check, lint, tests and the build, in that order", () => {
    expect(pkg.scripts.check).toBe("tsc --noEmit && npm run lint && npm test && npm run build");
  });

  // S8a: one command per area builds its map pack and its street graph from the same extract.
  it("area builds one area's map pack and graph with data/build-area.sh; the old single-ward scripts are gone", () => {
    expect(pkg.scripts.area).toBe("bash data/build-area.sh");
    expect(pkg.scripts.map).toBeUndefined();
    expect(pkg.scripts.graph).toBeUndefined();
  });

  it("users seeds the demo accounts from .env.local (S1)", () => {
    expect(pkg.scripts.users).toBe("node --env-file=.env.local --experimental-transform-types --no-warnings --import ./src/lib/__fixtures__/ts-register.mjs scripts/seed-users.ts");
  });

  it("demo:reset keeps the old demo database and starts a fresh, seeded one (S8)", () => {
    expect(pkg.scripts["demo:reset"]).toBe("node --env-file=.env.local --experimental-transform-types --no-warnings --import ./src/lib/__fixtures__/ts-register.mjs scripts/demo-reset.ts");
  });

  it("eval runs the frozen evaluation set through the active provider (S5)", () => {
    expect(pkg.scripts.eval).toBe("node --experimental-transform-types --no-warnings --import ./src/lib/__fixtures__/ts-register.mjs scripts/eval.ts");
  });

  it("build runs the service-worker check after next build", () => {
    expect(pkg.scripts.build).toBe("next build && node scripts/check-sw.mjs");
  });
});
