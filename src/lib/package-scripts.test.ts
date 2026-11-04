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

  it("map builds the offline map pack with data/build-map.sh", () => {
    expect(pkg.scripts.map).toBe("bash data/build-map.sh");
  });

  it("graph rebuilds the routing graph with data/build-graph.sh", () => {
    expect(pkg.scripts.graph).toBe("bash data/build-graph.sh");
  });

  it("users seeds the demo accounts from .env.local (S1)", () => {
    expect(pkg.scripts.users).toBe("node --env-file=.env.local --experimental-transform-types --no-warnings --import ./src/lib/__fixtures__/ts-register.mjs scripts/seed-users.ts");
  });

  it("eval runs the frozen evaluation set through the active provider (S5)", () => {
    expect(pkg.scripts.eval).toBe("node --experimental-transform-types --no-warnings --import ./src/lib/__fixtures__/ts-register.mjs scripts/eval.ts");
  });

  it("build runs the service-worker check after next build", () => {
    expect(pkg.scripts.build).toBe("next build && node scripts/check-sw.mjs");
  });
});
