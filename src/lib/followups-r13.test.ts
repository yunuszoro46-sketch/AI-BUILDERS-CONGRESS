import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// R13: the ISO-with-zone pattern lives in one place.
describe("R13: one ISO_WITH_ZONE", () => {
  it("is defined once and imported where it is used", () => {
    const read = (f: string) => fs.readFileSync(path.resolve(import.meta.dirname, f), "utf8");
    const defs = ["validate.ts", "strings.ts"].filter((f) => /const ISO_WITH_ZONE\s*=/.test(read(f)));
    expect(defs).toEqual(["validate.ts"]);
    expect(read("strings.ts")).toMatch(/import \{[^}]*ISO_WITH_ZONE[^}]*\} from "\.\/validate"/);
  });
});
