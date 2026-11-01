import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Chrome only offers "install" for a manifest with a 192x192 and a 512x512 PNG icon (plan B12).
// These icons are placeholders (a flat red square) until real artwork exists.

const pub = path.resolve(import.meta.dirname, "../../public");
const manifest = JSON.parse(fs.readFileSync(path.join(pub, "manifest.json"), "utf8"));
type Icon = { src: string; sizes: string; type: string; purpose?: string };
const icons: Icon[] = manifest.icons;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe("manifest icons", () => {
  it.each([192, 512])("has a %i x %i PNG icon", (size) => {
    const icon = icons.find((i) => i.sizes === `${size}x${size}`);
    expect(icon, `no ${size}x${size} icon`).toBeDefined();
    expect(icon!.type).toBe("image/png");
    expect(icon!.src.startsWith("/")).toBe(true);
  });

  it.each([192, 512])("the %i icon file exists, is a real PNG and has exactly those dimensions", (size) => {
    const icon = icons.find((i) => i.sizes === `${size}x${size}`)!;
    const file = path.join(pub, icon.src);
    expect(fs.existsSync(file), file).toBe(true);
    const bytes = fs.readFileSync(file);
    expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    expect(bytes.subarray(12, 16).toString("ascii")).toBe("IHDR");
    expect(bytes.readUInt32BE(16)).toBe(size); // width
    expect(bytes.readUInt32BE(20)).toBe(size); // height
  });

  it("keeps the fields Chrome needs to offer install", () => {
    expect(manifest.name).toBeTruthy();
    expect(manifest.start_url).toBe("/");
    expect(manifest.display).toBe("standalone");
  });
});
