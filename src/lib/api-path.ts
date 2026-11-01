// True for /api and anything under /api/. The service worker sends these to the network only and
// never caches them (invariant 5). Shared by src/app/sw.ts and its test.
export function isApiPath(url: { pathname: string }): boolean {
  const p = url.pathname;
  return p === "/api" || p.startsWith("/api/");
}
