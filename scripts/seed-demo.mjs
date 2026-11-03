// Seeds a running gateway with simulated reports through the real API (T20). No dependencies: Node's fetch.
//
//   node scripts/seed-demo.mjs [--gateway http://localhost:3000] [--seed 1] [--log path] [--no-log] [--assess]
//   VERIFIER_PIN=... node scripts/seed-demo.mjs        # with the PIN it also acknowledges, confirms, clears, locates
//
// Every report's note starts with "SIMULATED: ", the only mark the report contract allows (device_id is never
// shown on the dashboard). Ids come from a seeded generator, so running it twice is a set of repeats: no new
// rows and byte-identical receipts. Hazards sit on real edges of public/graph.json. The PIN is read from the
// environment, sent as a header, and never printed or logged.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const SIMULATED_PREFIX = "SIMULATED: "; // keep equal to src/lib/simulated.ts (a test checks)

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (rnd, n) => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join("");
const uuid = (rnd) => `${hex(rnd, 8)}-${hex(rnd, 4)}-4${hex(rnd, 3)}-${"89ab"[Math.floor(rnd() * 4)]}${hex(rnd, 3)}-${hex(rnd, 12)}`;
const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];
const round6 = (x) => Math.round(x * 1e6) / 1e6;

const SOS_COUNT = 8;
const HAZARD_COUNT = 6;
const SITUATIONS = ["trapped", "injured", "fire", "medical", "other", "unknown"];
const PEOPLE = ["1", "2-5", "6+"];
const HAZARD_TYPES = ["blocked", "flood", "fire"];
const BLOOD = ["A+", "B+", "O+", "AB+", "O-", "unknown"];

/** Builds the reports and the planned verifier actions. Pure and deterministic for (graph, seed, now). */
export function buildSeed({ graph, ward, seed = 1, now = new Date() }) {
  const rnd = mulberry32(seed * 7919 + 17);
  const { west, south, east, north } = ward.bbox;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const nodes = graph.nodes; // [id, lat, lon]
  const edges = graph.edges.filter((e) => e.len_m >= 30);
  const nodeById = new Map(nodes.map((n) => [n[0], n]));
  const reports = [];
  const base = {
    location_source: "gnss",
    app_version: "demo",
  };
  const minutesAgo = (m) => new Date(now.getTime() - m * 60_000).toISOString();

  for (let i = 0; i < SOS_COUNT; i++) {
    const n = pick(rnd, nodes);
    const r = {
      id: uuid(rnd),
      kind: "sos",
      device_id: uuid(rnd),
      created_at: minutesAgo(5 + Math.floor(rnd() * 90)),
      lat: round6(clamp(n[1] + (rnd() - 0.5) * 0.0004, south, north)),
      lon: round6(clamp(n[2] + (rnd() - 0.5) * 0.0004, west, east)),
      accuracy_m: 8 + Math.floor(rnd() * 32),
      ...base,
      people: pick(rnd, PEOPLE),
      situation: pick(rnd, SITUATIONS),
      note: `${SIMULATED_PREFIX}demo SOS ${i + 1}`,
      lang: i % 2 === 0 ? "bn" : "en",
    };
    if (i === 3) r.location_source = "manual";
    if (i < 3) {
      r.name = `Demo Person ${i + 1}`;
      r.blood_group = pick(rnd, BLOOD);
      r.age = 18 + Math.floor(rnd() * 60);
    }
    reports.push(r);
  }

  const used = new Set();
  for (let i = 0; i < HAZARD_COUNT; i++) {
    let e = pick(rnd, edges);
    while (used.has(e.id)) e = pick(rnd, edges);
    used.add(e.id);
    const a = nodeById.get(e.u);
    const b = nodeById.get(e.v);
    reports.push({
      id: uuid(rnd),
      kind: "hazard",
      device_id: uuid(rnd),
      created_at: minutesAgo(3 + Math.floor(rnd() * 120)),
      lat: round6((a[1] + b[1]) / 2),
      lon: round6((a[2] + b[2]) / 2),
      accuracy_m: 6 + Math.floor(rnd() * 20),
      ...base,
      hazard_type: pick(rnd, HAZARD_TYPES),
      edge_id: e.id,
      note: `${SIMULATED_PREFIX}demo hazard ${i + 1}`,
      lang: i % 2 === 0 ? "en" : "bn",
    });
  }

  const sos = reports.filter((r) => r.kind === "sos");
  const haz = reports.filter((r) => r.kind === "hazard");
  const verifier = [
    { id: sos[0].id, action: "acknowledged" },
    { id: sos[1].id, action: "acknowledged" },
    { id: sos[1].id, action: "locate" },
    { id: haz[0].id, action: "confirmed" },
    { id: haz[1].id, action: "confirmed" },
    { id: haz[2].id, action: "cleared", reason: "dismissed" },
  ];
  return { seed, reports, verifier };
}

async function call(fetchFn, url, init) {
  try {
    const res = await fetchFn(url, init);
    return { ok: res.ok, status: res.status, text: await res.text() };
  } catch {
    return { ok: false, status: 0, text: "" };
  }
}

/** Posts the seed through the API. Never throws; returns counts. The PIN is never put in the result. */
export async function runSeed({ fetch: fetchFn = fetch, gateway, seed, pin, assess = false }) {
  const root = gateway.replace(/\/$/, "");
  const out = { posted: 0, failed: 0, receipts: {}, verifier_done: 0, verifier_failed: 0, verifier_skipped: !pin, errors: [] };
  for (const r of seed.reports) {
    const res = await call(fetchFn, `${root}/api/report`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(r) });
    if (res.status === 200) {
      out.posted++;
      out.receipts[r.id] = res.text;
      // --assess: the same report again through /api/submit, which is a repeat (same id) and so also runs the assessment.
      if (assess) await call(fetchFn, `${root}/api/submit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(r) });
    } else {
      out.failed++;
      out.errors.push(`report ${r.id}: ${res.status === 0 ? "no answer" : "HTTP " + res.status}`);
    }
  }
  if (!pin) return out;
  for (const a of seed.verifier) {
    const headers = { "Content-Type": "application/json", "X-Verifier-Pin": pin };
    const res =
      a.action === "locate"
        ? await call(fetchFn, `${root}/api/alert/${a.id}`, { method: "POST", headers })
        : await call(fetchFn, `${root}/api/verify/${a.id}`, { method: "POST", headers, body: JSON.stringify({ state: a.action, ...(a.reason ? { reason: a.reason } : {}) }) });
    if (res.status === 200) out.verifier_done++;
    else {
      out.verifier_failed++;
      out.errors.push(`${a.action} ${a.id}: ${res.status === 0 ? "no answer" : "HTTP " + res.status}`);
    }
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
  };
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const gateway = opt("--gateway", "http://localhost:3000");
  const seedNo = Number(opt("--seed", "1"));
  const graph = JSON.parse(fs.readFileSync(path.join(root, "public/graph.json"), "utf8"));
  const ward = JSON.parse(fs.readFileSync(path.join(root, "data/ward.json"), "utf8"));
  const seed = buildSeed({ graph, ward, seed: seedNo, now: new Date() });
  const pin = process.env.VERIFIER_PIN || undefined;
  console.log(`Seeding ${gateway}: ${seed.reports.length} simulated reports${pin ? ", with verifier actions" : " (set VERIFIER_PIN to also acknowledge, confirm, clear and locate)"}`);
  const out = await runSeed({ gateway, seed, pin, assess: args.includes("--assess") });
  console.log(`posted ${out.posted}, failed ${out.failed}` + (pin ? `, verifier done ${out.verifier_done}, failed ${out.verifier_failed}` : ""));
  for (const e of out.errors) console.log("  " + e);
  if (!args.includes("--no-log")) {
    const logPath = path.resolve(opt("--log", path.join(root, "docs/demo-output/seed-log.json")));
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    const log = { seed: seedNo, gateway, at: new Date().toISOString(), posted: out.posted, failed: out.failed, verifier_done: out.verifier_done, verifier_failed: out.verifier_failed, ids: seed.reports.map((r) => ({ id: r.id, kind: r.kind })) };
    fs.writeFileSync(logPath, JSON.stringify(log, null, 2) + "\n");
    console.log(`log: ${path.relative(root, logPath)}`);
  }
  if (out.failed || out.verifier_failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
