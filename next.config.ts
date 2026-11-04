import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  // The dev server has no service worker (CLAUDE.md).
  disable: process.env.NODE_ENV === "development",
  // Precache top-level public files only, never public/map (no install icons: no PWA install flow, plan v7): a precached .pmtiles
  // answers Range requests with the whole file and the map renders nothing (T04 browser check,
  // 3 Nov 2026). Under the pivot there is no service-worker offline pack (TASKS T05).
  globPublicPatterns: ["*"],
});

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
};

export default withSerwist(nextConfig);
