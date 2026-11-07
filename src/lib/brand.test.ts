import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { APP_NAME, APP_NAME_BN, uiText, UI_KEYS } from "./strings";

// R1 (Plan v10, owner 7 Nov 2026): the product is Rokkha (রক্ষা). Nothing a person sees says QuakeShield; the repo
// name, code identifiers and data-testids stay as they are.

const root = path.resolve(import.meta.dirname, "../..");
const withoutComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("R1: the visible name is Rokkha (রক্ষা)", () => {
  it("the name in English and Bangla", () => {
    expect(APP_NAME).toBe("Rokkha");
    expect(APP_NAME_BN).toBe("রক্ষা");
  });
  it("no UI string, in either language, says QuakeShield", () => {
    for (const k of UI_KEYS) for (const lang of ["en", "bn"] as const) expect(uiText(k, lang) ?? "", k).not.toMatch(/QuakeShield/i);
  });
  it("the browser title is 'Rokkha · রক্ষা', and no page sets a title with the old name", () => {
    expect(fs.readFileSync(path.join(root, "src/app/layout.tsx"), "utf8")).toMatch(/title: `\$\{APP_NAME\} · \$\{APP_NAME_BN\}`/);
    const pages = fs.readdirSync(path.join(root, "src/app"), { recursive: true }).map(String).filter((f) => /\.tsx$/.test(f) && !f.includes(".test."));
    for (const f of pages) expect(withoutComments(fs.readFileSync(path.join(root, "src/app", f), "utf8")), f).not.toMatch(/QuakeShield/);
  });
});
