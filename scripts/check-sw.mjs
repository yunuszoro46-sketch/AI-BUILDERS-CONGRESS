// Runs after `next build`. Fails the build if the generated service worker could cache /api
// (invariant 5). Checks the built artefact, not the source, so a broken wiring in src/app/sw.ts
// or a serwist change is caught where it matters.
//
// Review finding 2 (2 Nov 2026): isApiPath() had unit tests, but nothing checked sw.js itself.
// Serwist minifies class names, so the handler is identified by what it does, not what it is called.

import fs from "node:fs";
import path from "node:path";

const file = path.resolve(process.cwd(), "public/sw.js");
if (!fs.existsSync(file)) {
  console.error(`[check-sw] ${file} not found; run next build first`);
  process.exit(2);
}
const sw = fs.readFileSync(file, "utf8");
const problems = [];

// 1. The /api matcher: both the bare "/api" equality and the "/api/" prefix test, next to a handler.
const matcherAt = sw.indexOf('"/api"');
const matcherSeg = matcherAt >= 0 ? sw.slice(matcherAt, matcherAt + 300) : "";
const handlerName = /handler:\s*new\s+(\w+)\b/.exec(matcherSeg)?.[1];
if (matcherAt < 0 || !matcherSeg.includes('"/api/"')) {
  problems.push('the /api matcher is missing (expected "/api" and "/api/" tests next to each other)');
} else if (!handlerName) {
  problems.push("the /api matcher has no handler constructed next to it");
}

// 2. That handler must be network-only: its class fetches and never reads or writes a cache.
function classBody(name) {
  const start = sw.search(new RegExp(`(?:^|[^\\w$])${name}\\s*=\\s*class\\b|class\\s+${name}\\b`));
  if (start < 0) return null;
  const open = sw.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < sw.length; i++) {
    if (sw[i] === "{") depth++;
    else if (sw[i] === "}" && --depth === 0) return sw.slice(open, i + 1);
  }
  return null;
}
if (handlerName) {
  const body = classBody(handlerName);
  if (!body) problems.push(`cannot find the class ${handlerName} used as the /api handler`);
  else {
    if (!/\.fetch\(/.test(body)) problems.push(`the /api handler class ${handlerName} does not call fetch`);
    const cacheUse = body.match(/cachePut|cacheMatch|caches\.open|\.put\(|\.match\(/);
    if (cacheUse) problems.push(`the /api handler class ${handlerName} touches a cache (${cacheUse[0]}); it must be NetworkOnly`);
  }
}

// 3. The precache manifest must not contain an API URL.
const urls = [...sw.matchAll(/['"]url['"]\s*:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
const apiUrls = urls.filter((u) => {
  const p = u.split("?")[0];
  return p === "/api" || p.startsWith("/api/");
});
if (apiUrls.length) problems.push(`precache manifest contains API URLs: ${apiUrls.join(", ")}`);

// 4. Map files must not be precached: a precached .pmtiles answers a Range request with the whole
// file (HTTP 200), which the pmtiles reader rejects, so the map shows nothing. Found in the T04
// browser check, 3 Nov 2026. Under the pivot there is no service-worker offline pack (TASKS T05).
const mapUrls = urls.filter((u) => u.split("?")[0].startsWith("/map/"));
if (mapUrls.length) problems.push(`precache manifest contains map files: ${mapUrls.join(", ")}`);
if (urls.length === 0) problems.push("no precache manifest entries found; the worker may not be the serwist build");

if (problems.length) {
  for (const p of problems) console.error(`[check-sw] FAIL: ${p}`);
  process.exit(1);
}
console.log(
  `[check-sw] ok: /api matcher -> network-only handler ${handlerName}; ${urls.length} precache entries, none under /api or /map`,
);
