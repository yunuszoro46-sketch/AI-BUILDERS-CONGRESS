// Seeds a running gateway with simulated reports through the real API (T20). No dependencies: Node's fetch.
//
//   node scripts/seed-demo.mjs [--area old-dhaka|feni|shyamoli] [--gateway http://localhost:3000] [--seed 1] [--log path] [--no-log] [--assess]
//   node scripts/seed-demo.mjs --area feni --surge [--seed 2]     M-E demo: 5 SOS in one Feni cell now (a new --seed to repeat)
//
// Every report's note starts with "SIMULATED: ", the only mark the report contract allows (device_id is never
// shown on the dashboard). Ids come from a seeded generator, so running it twice is a set of repeats: no new
// rows and byte-identical receipts. Hazards sit on real edges of the area's street graph. S8: Old Dhaka (the default) gets a
// small written set in real lanes (earthquake); F1: Feni gets one too (flood, August 2024 style); any other area gets the
// generated set. It only reports, as a citizen
// would: verifying, confirming and clearing are a signed-in coordinator's actions (invariant 9; S3 retired the
// verifier PIN and the locate beacon this script used to drive).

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

// S8 part 1: Old Dhaka's written set. Each SOS is placed at the street node nearest a named lane from OpenStreetMap
// (7 Nov 2026); one old building on Shakhari Bazar Road has four reports from three phones that disagree on how many
// people are inside. Notes are Bangla, English and Banglish, as people write them. The full scenario is S10.
const OLD_DHAKA = [
  { at: [23.70998, 90.4087], dev: 0, ago: 41, people: "6+", situation: "trapped", note: "old 4-storey building collapsed on Shakhari Bazar Road, many people trapped inside" },
  { at: [23.70998, 90.4087], dev: 1, ago: 38, people: "1", situation: "trapped", note: "শাঁখারী বাজারে পুরনো বিল্ডিং ভেঙে পড়েছে, একজন আটকা মনে হয়" },
  { at: [23.70998, 90.4087], dev: 2, ago: 35, people: "6+", situation: "trapped", note: "Shakhari bazar e building venge porse, onek manush bhitore trapped" },
  { at: [23.70998, 90.4087], dev: 1, ago: 22, situation: "trapped", note: "dust and screaming near the collapsed building, people trapped, not sure how many" },
  { at: [23.71398, 90.39854], dev: 3, ago: 30, people: "2-5", situation: "injured", note: "মিটফোর্ড রোডে দেয়াল পড়ে দুইজন আহত" },
  { at: [23.71144, 90.40387], dev: 4, ago: 18, situation: "fire", note: "smoke from a cloth market on Islampur Road" },
  { at: [23.72096, 90.38877], dev: 5, ago: 26, situation: "other", note: "Lalbagh fort er pashe gali te ekta bari helano, manush ache kina jani na" },
  { at: [23.71655, 90.39604], dev: 6, ago: 15, people: "1", situation: "injured", note: "elderly man injured, stairs broken, Urdu Road" },
  { at: [23.71596, 90.39298], dev: 7, ago: 12, people: "1", situation: "medical", note: "ওয়াটার ওয়ার্কস রোডে একজন অসুস্থ, শ্বাসকষ্ট" },
  { at: [23.70951, 90.40798], dev: 8, ago: 9, people: "2-5", situation: "trapped", note: "Patuatuli te dokan er upor chad pore gese, 2-3 jon atka" },
];
const OLD_DHAKA_HAZARDS = [
  { at: [23.71708, 90.39894], ago: 20, hazard_type: "blocked", note: "rubble blocks Becharam Deory Lane" },
  { at: [23.71425, 90.40908], ago: 14, hazard_type: "blocked", note: "English Road blocked by a fallen wall" },
];

// F1: Feni's written set (flood). Each SOS at the street node nearest a named lane from OpenStreetMap (7 Nov 2026); one
// house on Munshi Bari Road has four reports from three phones that disagree on how many people are on its roof.
const FENI = [
  { at: [23.00959, 91.40223], dev: 0, ago: 44, people: "6+", situation: "trapped", note: "water rising fast on Munshi Bari Road, ground floor under water, many people on the roof of a two-storey house" },
  { at: [23.00959, 91.40223], dev: 1, ago: 39, people: "1", situation: "trapped", note: "মুন্সী বাড়ি রোডে পানি বাড়ছে, ছাদে একজন আটকা" },
  { at: [23.00959, 91.40223], dev: 2, ago: 33, people: "6+", situation: "trapped", note: "Munshi bari road e pani buk porjonto, chade onek manush, nouka lagbe" },
  { at: [23.00959, 91.40223], dev: 1, ago: 20, situation: "trapped", note: "still on the roof near Munshi Bari Road, water still rising, not sure how many people" },
  { at: [23.00778, 91.40072], dev: 3, ago: 36, people: "2-5", situation: "trapped", note: "ট্রাঙ্ক রোডে কোমর পানি, দোকানের ভিতরে তিনজন আটকা" },
  { at: [23.01073, 91.40102], dev: 4, ago: 28, people: "1", situation: "trapped", note: "elderly woman on College Road cannot walk, water inside the house" },
  { at: [23.01136, 91.39694], dev: 5, ago: 24, people: "1", situation: "medical", note: "Doctor para te amar nana, 80 bochor, hatte pare na, ghore pani dhukse" },
  { at: [23.02064, 91.40312], dev: 6, ago: 17, people: "2-5", situation: "trapped", note: "family of five on the roof, Kamal Hajari Road, water at the windows" },
  { at: [23.01726, 91.4042], dev: 7, ago: 12, people: "2-5", situation: "trapped", note: "চিশতিয়া রোডে বাচ্চাসহ পরিবার টিনের চালে, পানি বাড়ছে" },
  { at: [23.01782, 91.40174], dev: 8, ago: 7, people: "1", situation: "other", note: "school road er pashe pani bere jacche, srot onek, ekjon bhese gese mone hoy" },
];
const FENI_HAZARDS = [
  { at: [23.02165, 91.4025], ago: 25, hazard_type: "flood", note: "Feni Road under water, cars cannot pass" },
  { at: [23.01363, 91.40223], ago: 11, hazard_type: "flood", note: "Station Road flooded, strong current" },
];

// `salt` gives each area its own ids: the same seed number in two areas must not repeat ids, or the second area's
// reports are taken as repeats and nothing is stored. Old Dhaka keeps salt 0, so its ids are unchanged.
function writtenSeed({ graph, seed, now }, SOS, HAZARDS, salt) {
  const rnd = mulberry32(seed * 7919 + 17 + salt);
  const nodes = graph.nodes; // [id, lat, lon]
  const nodeById = new Map(nodes.map((n) => [n[0], n]));
  const d2 = (lat, lon, n) => (n[1] - lat) ** 2 + (n[2] - lon) ** 2;
  const nearestNode = ([lat, lon]) => nodes.reduce((best, n) => (d2(lat, lon, n) < d2(lat, lon, best) ? n : best));
  // A point on the street itself: the middle vertex of its drawn line, or the middle of a straight segment.
  const mid = (e) => {
    if (e.geom && e.geom.length > 2) return e.geom[Math.floor(e.geom.length / 2)];
    const a = nodeById.get(e.u), b = nodeById.get(e.v);
    return [(a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  };
  // Only segments of 40 m or more, so the hazard line is longer than the marker drawn on it.
  const visible = graph.edges.filter((e) => e.len_m >= 40);
  const nearestEdge = ([lat, lon]) => visible.reduce((best, e) => { const m = mid(e), mb = mid(best); return (m[0] - lat) ** 2 + (m[1] - lon) ** 2 < (mb[0] - lat) ** 2 + (mb[1] - lon) ** 2 ? e : best; });
  const minutesAgo = (m) => new Date(now.getTime() - m * 60_000).toISOString();
  const devices = Array.from({ length: 9 }, () => uuid(rnd));
  const lang = (text) => (/[ঀ-৿]/u.test(text) ? "bn" : "en");
  const reports = SOS.map((x, i) => {
    const n = nearestNode(x.at);
    // reports of one building stand a few metres apart, as phones do
    const jitter = (k) => round6(k + (i % 4) * 0.00002);
    const r = {
      id: uuid(rnd), kind: "sos", device_id: devices[x.dev], created_at: minutesAgo(x.ago),
      lat: jitter(n[1]), lon: jitter(n[2]), accuracy_m: 10 + (i % 5) * 4, location_source: "gnss", app_version: "demo",
      situation: x.situation, note: `${SIMULATED_PREFIX}${x.note}`, lang: lang(x.note),
    };
    if (x.people) r.people = x.people;
    return r;
  });
  for (const h of HAZARDS) {
    const e = nearestEdge(h.at);
    const [lat, lon] = mid(e);
    reports.push({
      id: uuid(rnd), kind: "hazard", device_id: uuid(rnd), created_at: minutesAgo(h.ago), lat: round6(lat), lon: round6(lon),
      accuracy_m: 12, location_source: "gnss", app_version: "demo", hazard_type: h.hazard_type, edge_id: e.id,
      note: `${SIMULATED_PREFIX}${h.note}`, lang: "en",
    });
  }
  return { seed, reports };
}

// M-E demo (`--surge`): five SOS about water from five phones in one Feni cell, all sent "just now", so the cell shows an
// unusual surge on /ops. Placed at the street node nearest a point in the low land east of the town (OSM, 7 Nov 2026).
const FENI_SURGE_AT = [23.0245, 91.4105];
const FENI_SURGE = [
  "water coming into the house fast, children on the bed",
  "পানি দ্রুত বাড়ছে, ঘরে কোমর পানি, বের হতে পারছি না",
  "pani khub druto barche, amra chade uthsi",
  "flood water at the door, my mother cannot walk",
  "ঘরে পানি ঢুকছে, বৃদ্ধ বাবা আটকা",
];
export function buildSurge({ graph, area, seed = 1, now = new Date() }) {
  if (area.id !== "feni") throw new Error("--surge is written for Feni");
  const rnd = mulberry32(seed * 7919 + 17 + 271_828);
  const [lat0, lon0] = FENI_SURGE_AT;
  const n = graph.nodes.reduce((best, x) => ((x[1] - lat0) ** 2 + (x[2] - lon0) ** 2 < (best[1] - lat0) ** 2 + (best[2] - lon0) ** 2 ? x : best));
  const reports = FENI_SURGE.map((note, i) => ({
    id: uuid(rnd), kind: "sos", device_id: uuid(rnd), created_at: new Date(now.getTime() - (5 - i) * 60_000).toISOString(),
    lat: round6(n[1] + (i % 3) * 0.00003), lon: round6(n[2] + (i % 2) * 0.00003), accuracy_m: 12 + i * 3, location_source: "gnss",
    app_version: "demo", situation: "trapped", note: `${SIMULATED_PREFIX}${note}`, lang: /[ঀ-৿]/u.test(note) ? "bn" : "en",
  }));
  return { seed, reports };
}

/** Builds the reports. Pure and deterministic for (graph, area, seed, now). */
export function buildSeed({ graph, area, seed = 1, now = new Date() }) {
  if (area.id === "old-dhaka") return writtenSeed({ graph, seed, now }, OLD_DHAKA, OLD_DHAKA_HAZARDS, 0);
  if (area.id === "feni") return writtenSeed({ graph, seed, now }, FENI, FENI_HAZARDS, 104_729);
  const rnd = mulberry32(seed * 7919 + 17);
  const { west, south, east, north } = area.bbox;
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

  return { seed, reports };
}

async function call(fetchFn, url, init) {
  try {
    const res = await fetchFn(url, init);
    return { ok: res.ok, status: res.status, text: await res.text() };
  } catch {
    return { ok: false, status: 0, text: "" };
  }
}

/** Posts the seed through the API. Never throws; returns counts. */
export async function runSeed({ fetch: fetchFn = fetch, gateway, seed, assess = false }) {
  const root = gateway.replace(/\/$/, "");
  const out = { posted: 0, failed: 0, receipts: {}, errors: [] };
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
  // S8a: any area; Old Dhaka (the main demo area) by default.
  const areaId = opt("--area", "old-dhaka");
  const graph = JSON.parse(fs.readFileSync(path.join(root, `public/map/areas/${areaId}/graph.json`), "utf8"));
  const area = JSON.parse(fs.readFileSync(path.join(root, `data/areas/${areaId}.json`), "utf8"));
  const seed = (args.includes("--surge") ? buildSurge : buildSeed)({ graph, area, seed: seedNo, now: new Date() });
  console.log(`Seeding ${gateway}: ${seed.reports.length} simulated reports in ${area.name}`);
  const out = await runSeed({ gateway, seed, assess: args.includes("--assess") });
  console.log(`posted ${out.posted}, failed ${out.failed}`);
  for (const e of out.errors) console.log("  " + e);
  if (!args.includes("--no-log")) {
    const logPath = path.resolve(opt("--log", path.join(root, "docs/demo-output/seed-log.json")));
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    const log = { seed: seedNo, gateway, at: new Date().toISOString(), posted: out.posted, failed: out.failed, ids: seed.reports.map((r) => ({ id: r.id, kind: r.kind })) };
    fs.writeFileSync(logPath, JSON.stringify(log, null, 2) + "\n");
    console.log(`log: ${path.relative(root, logPath)}`);
  }
  if (out.failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
