import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/test-setup.ts"],
    // Tests must never create or touch a real gateway.db.
    env: { DB_PATH: ":memory:" },
  },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
});
