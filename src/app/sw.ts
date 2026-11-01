/// <reference lib="webworker" />
import { isApiPath } from "@/lib/api-path";
import { NetworkOnly, Serwist, type PrecacheEntry, type SerwistGlobalConfig } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

// T01 minimal worker. T05 adds map, glyph and graph precache and Range handling.
const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  runtimeCaching: [
    // Invariant 5: /api/* is never cached.
    { matcher: ({ url }) => isApiPath(url), handler: new NetworkOnly() },
  ],
});

serwist.addEventListeners();
