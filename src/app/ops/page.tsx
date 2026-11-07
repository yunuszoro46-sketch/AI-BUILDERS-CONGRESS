"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DEMO_AREAS, opsAreaOrDefault } from "@/lib/areas";
import type { Priority } from "@/lib/assessment";
import { nextDecisions, suggestTeam, type BoardIncident, type Decision } from "@/lib/board";
import { buildGrid, cellStates, gridFeatures, GRID_LEGEND_NO_REPORTS } from "@/lib/grid";
import { HAZARD_COLOR } from "@/lib/map-theme";
import type { MapLayers } from "../map/MapView";
import FloodPanel, { type FloodView } from "./FloodPanel";
import { EXTENT_COLOR, FLOOD_COLORS } from "@/lib/flood-view";
import { SURGE_RULE_VARS, surgeFeatures, surgesOnMap } from "@/lib/surge-view";
import type { Surge } from "@/lib/surge";
import LastUpdate from "../components/LastUpdate";
import MissionSteps from "../components/MissionSteps";
import { ageText, priorityColor, priorityLetter } from "@/lib/incident-view";
import { rangeLabel } from "@/lib/people";
import { uiText } from "@/lib/strings";

// The coordinator's operations board (S2; S8 part 1: map-first). A client-fetched shell: the HTML holds no report data,
// everything comes from /api/ops/* with the session cookie (SPEC §4) and refreshes every 5 s. The map shows incidents by
// priority and missions at their incident; "Do this next" (src/lib/board.ts) lists the decisions waiting, each with one
// button that uses the existing, permission-checked route. AI output is always labelled as an advisory suggestion; every
// human action in the history shows a name and an organisation. Nothing here decides anything by itself.

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const MapView = dynamic(() => import("../map/MapView"), { ssr: false, loading: () => <div className="h-full w-full bg-canvas" /> });
const AREA_KEY = "qs_ops_area_f1"; // this browser's last chosen area (a convenience; nothing else depends on it). F1: new key, so every browser opens on Feni once

type Status = "open" | "verified" | "dismissed" | "in_response" | "resolved" | "closed" | "merged";
type Listed = BoardIncident & { status: Status; reopened: boolean; reports: { id: string; note: string | null; received_at: string; lat: number; lon: number }[] };
type Layers = MapLayers;
type SurgeCard = Surge & { latest_incident: string | null };
type Ai = { status: "ok"; incident_type: string; priority: string; confidence: number; summary: string; evidence: string[]; uncertainty: string[]; missing_information: string[]; recommended_human_action: string; provider: string; model: string; prompt_version?: string } | { status: "unavailable"; failure_reason: string } | { status: "pending" };
type Ev = { id: number; type: string; actor_kind: string; username: string | null; organisation: string | null; from_value: string | null; to_value: string | null; note: string | null; at: string; report_id: string | null };
type Source = { kind: "report" | "mission"; sourceId: string; min: number | null; max: number | null; at: string; team?: string; mission_status?: string };
type MissionUpdate = { from_status: string | null; to_status: string; rescued: number | null; note: string | null; username: string; organisation: string; at: string };
type Mission = { id: string; team: string; status: string; brief: string; updates: MissionUpdate[] };
type Team = { name: string; active_missions: number; base: { lat: number; lon: number; label: string } | null };
type Verified = { min: number; max: number | null; username: string; organisation: string; at: string; note: string | null };
type People = { condition: "possibly_trapped" | "injured" | "needs_help" | "rescued"; sources: Source[]; conflict: boolean; verified: Verified | null }[];
type Sugg = { id: number; kind: "link" | "priority"; report_id: string; target_report_id: string | null; target_incident_id: string | null; value: string | null; decision: "accepted" | "rejected" | null; decided_username: string | null; decided_organisation: string | null; moot: boolean };
type View = { missions: Mission[]; suggestions: Sugg[]; people: People; incident: Listed & { created_at: string }; reports: { id: string; kind: string; state: string; note: string | null; received_at: string; situation: string | null; people: string | null; ai: Ai }[]; timeline: Ev[] };

const btn = "min-h-11 rounded-md border border-line-strong px-3 text-sm hover:bg-raised disabled:opacity-60";
const primary = "min-h-11 rounded-md bg-action px-3 text-sm font-semibold text-action-ink disabled:opacity-60";
const wide = "min-h-12 w-full rounded-md bg-action px-4 text-base font-semibold text-action-ink disabled:opacity-60"; // the one button on a card
const field = "mt-1 w-full rounded-md border border-line-strong bg-raised px-2 py-1.5 text-sm text-ink";
const short = (id: string) => id.slice(0, 8);
const noteOf = (n: string | null) => (n && n.length > 60 ? n.slice(0, 60) + "…" : n ?? "—");
const teamShort = (name: string) => name.replace(/\s*\(simulated\)\s*$/i, ""); // the SIMULATED label is added separately
const priorityText = (p: Priority | null) => (p ? t(`op_p_${p}`) : t("op_p_none"));
const waitingText = (m: number) => (m < 60 ? t("op_next_waiting", { m }) : m < 1440 ? t("op_next_waiting_h", { h: Math.floor(m / 60) }) : t("op_next_waiting_d", { d: Math.floor(m / 1440) }));

async function send(url: string, body: unknown): Promise<{ ok: true } | { ok: false; status: number; reason: string }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return { ok: true };
    const j = (await res.json().catch(() => ({}))) as { reason?: string; error?: string };
    return { ok: false, status: res.status, reason: j.reason ?? j.error ?? String(res.status) };
  } catch {
    return { ok: false, status: 0, reason: "network" };
  }
}

export default function OpsPage() {
  const [list, setList] = useState<Listed[] | null>(null);
  const [gate, setGate] = useState<"ok" | "signin" | "forbidden">("ok");
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [teams, setTeams] = useState<Team[]>([]);
  // UI pass: the phone shows one section at a time (desktop shows them all); the age of the data and a failed refresh.
  const [tab, setTab] = useState<"map" | "next" | "list" | "details">("next");
  const [lastOk, setLastOk] = useState<number | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  // S8a: the area shown on the map. F1: Feni by default; the choice is remembered in this browser only.
  const [areaId, setAreaId] = useState<string>(() => opsAreaOrDefault(null).id);
  useEffect(() => {
    try {
      setAreaId(opsAreaOrDefault(localStorage.getItem(AREA_KEY)).id);
    } catch {
      // storage blocked: keep the default
    }
  }, []);
  const area = opsAreaOrDefault(areaId);
  const [layers, setLayers] = useState<Layers>({ grid: true, incidents: true, hazards: true, missions: true, landmarks: true, surge: true, flood: false, extent: false, buildings: false });
  const [flood, setFlood] = useState<FloodView | null>(null);
  // M2: 3D buildings on by default only on wide screens (a phone keeps the flat map; checked at 390 px).
  const [three, setThree] = useState(false);
  useEffect(() => {
    try { setThree(window.matchMedia("(min-width: 1024px)").matches); } catch { /* keep 2D */ }
  }, []);
  const floodOn = !!(layers.flood || layers.extent || layers.buildings);
  // M-E: unusual SOS surges in the shown area, refreshed with the list (src/lib/surge.ts; the rule is on each card).
  const [surges, setSurges] = useState<SurgeCard[]>([]);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const r = await fetch(`/api/ops/surges?area=${area.id}`, { cache: "no-store" }).catch(() => null);
      if (live && r?.ok) setSurges(((await r.json()) as { surges: SurgeCard[] }).surges);
    };
    void load();
    const timer = setInterval(load, 5000);
    return () => { live = false; clearInterval(timer); };
  }, [area.id]);
  const grid = useMemo(() => buildGrid(area.bbox), [area.bbox]);
  const surgeData = useMemo(() => surgeFeatures(grid, surges), [grid, surges]);
  function chooseArea(id: string) {
    setAreaId(opsAreaOrDefault(id).id);
    try {
      localStorage.setItem(AREA_KEY, id);
    } catch {
      // not remembered; the choice still applies now
    }
  }
  const now = Date.now();

  const loadList = useCallback(async () => {
    const res = await fetch("/api/ops/incidents", { cache: "no-store" }).catch(() => null);
    if (res?.status === 401) return setGate("signin");
    if (res?.status === 403) return setGate("forbidden");
    if (!res?.ok) return setRefreshFailed(true); // keep showing the last list, and say so
    setList(((await res.json()) as { incidents: Listed[] }).incidents);
    setLastOk(Date.now());
    setRefreshFailed(false);
    // Teams refresh with the list, so the suggested team is always a free one.
    const tr = await fetch("/api/ops/teams", { cache: "no-store" }).catch(() => null);
    if (tr?.ok) setTeams(((await tr.json()) as { teams: Team[] }).teams);
  }, []);
  const loadView = useCallback(async (id: string) => {
    const res = await fetch(`/api/ops/incidents/${id}`, { cache: "no-store" }).catch(() => null);
    if (res?.ok) setView((await res.json()) as View);
  }, []);

  useEffect(() => {
    void loadList();
    // The open incident refreshes too, so a team's progress shows without a click.
    const timer = setInterval(() => {
      void loadList();
      if (selected) void loadView(selected);
    }, 5000);
    return () => clearInterval(timer);
  }, [loadList, loadView, selected]);
  useEffect(() => {
    if (selected) void loadView(selected);
  }, [selected, loadView]);

  // Open an incident's details from a card or the map; the heading takes focus for keyboard and screen-reader users.
  function open(id: string) {
    setSelected(id);
    setTab("details");
    requestAnimationFrame(() => {
      const h = document.getElementById("ops-detail");
      h?.scrollIntoView({ block: "start", behavior: "smooth" });
      document.getElementById("ops-detail-h")?.focus();
    });
  }

  async function act(url: string, body: unknown): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setMsg(null);
    const r = await send(url, body);
    // A 409 is either a stale view (the server says "reload") or a rule refusing the action; only the first means
    // "someone else changed it".
    if (!r.ok) setMsg(r.status === 409 && /reload/.test(r.reason) ? t("op_conflict") : t("op_failed", { reason: r.reason }));
    await loadList();
    if (selected) await loadView(selected);
    setBusy(false);
    return r.ok;
  }

  const incidents = useMemo(() => list ?? [], [list]);
  // S8 part 2: the 250 m grid from report positions and the times a team reported itself on site (never people counts).
  // A team's presence (on site) and its field observations (a note on site or at completion, or a rescued count) mark
  // the cells of that incident's reports, where it went. Only observations make a cell field-assessed (owner, 7 Nov).
  const states = useMemo(() => {
    const at = (pick: (m: Listed["missions"][number]) => string | null | undefined) =>
      incidents.flatMap((i) => i.missions.flatMap((m) => { const time = pick(m); return time ? i.reports.map((r) => ({ lat: r.lat, lon: r.lon, at: time })) : []; }));
    return cellStates(grid, incidents.flatMap((i) => i.reports), { onSite: at((m) => m.on_site_at), observed: at((m) => m.observed_at) });
  }, [grid, incidents]);
  const gridData = useMemo(() => gridFeatures(grid, states), [grid, states]);
  const gridSummary = t("op_grid_summary", { reports: Object.values(states).filter((c) => c.state === "reports").length, field: Object.values(states).filter((c) => c.state === "field").length });
  const bases = useMemo(() => teams.filter((tm) => tm.base).map((tm) => ({ id: tm.name, lat: tm.base!.lat, lon: tm.base!.lon, label: `${teamShort(tm.name)} · ${t("op_simulated_base")}` })), [teams]);

  const surgeMap = surgesOnMap(surgeData, floodOn && flood ? flood.mode : null);

  if (gate !== "ok") {
    return (
      <main className="mx-auto max-w-md p-6 text-ink">
        <p>{gate === "signin" ? t("op_sign_in") : t("op_forbidden")}</p>
        <Link href="/login" className="text-focus underline">{t("lg_title")}</Link>
      </main>
    );
  }

  const others = (list ?? []).filter((i) => i.id !== selected).flatMap((i) => i.reports.map((r) => ({ ...r, incident: i.id })));


  const decisions = nextDecisions(incidents, now);
  const byId = new Map(incidents.map((i) => [i.id, i]));
  const mapIncidents = incidents.filter((i) => i.location && i.status !== "merged").map((i) => ({ id: i.id, lat: i.location!.lat, lon: i.location!.lon, priority: i.priority ?? i.ai_suggested_priority, byAi: i.priority === null && i.ai_suggested_priority !== null }));
  // One label per incident with missions, listing each team and its state; teams are SIMULATED and never tracked.
  const mapMissions = incidents.filter((i) => i.location && i.missions.length > 0).map((i) => ({
    id: i.id, lat: i.location!.lat, lon: i.location!.lon,
    label: i.missions.map((m) => `${teamShort(m.team)} · ${t("op_simulated")} · ${t(`ms_${m.status}`)}`).join("\n"),
    active: i.missions.some((m) => m.status !== "completed" && m.status !== "aborted"),
  }));


  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line bg-surface px-4 py-2">
        <h1 className="text-lg font-bold">{t("op_board_title")}</h1>
        <label className="min-w-0 max-w-full text-sm font-semibold">
          {t("op_area")}
          <select value={area.id} onChange={(e) => chooseArea(e.target.value)} className="mt-1 block min-h-11 w-full max-w-full rounded-md border border-line-strong bg-raised px-3 py-2 text-base text-ink" data-testid="ops-area-select">
            {DEMO_AREAS.map((a) => <option key={a.id} value={a.id}>{a.name_bn ? `${a.name} · ${a.name_bn}` : a.name}</option>)}
          </select>
        </label>
        <Link href="/login" className="text-sm text-focus underline">{t("op_account")}</Link>
      </header>
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-1.5">
        <LastUpdate at={lastOk} failed={refreshFailed} />
        {msg && <p role="alert" className="rounded-md bg-danger-bg px-2 py-1 text-sm text-danger-ink">{msg}</p>}
      </div>
      {/* Phone: one section at a time, chosen with these tabs. Desktop: map and details left, the side panel right. */}
      <div role="tablist" aria-label={t("op_tabs")} className="sticky top-0 z-10 grid grid-cols-4 border-b border-line bg-surface lg:hidden" data-testid="ops-tabs">
        {(["map", "next", "list", "details"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-12 px-1 text-sm ${tab === k ? "border-b-4 border-action font-semibold" : "text-ink-muted"}`} data-testid={`ops-tab-${k}`}>
            {t(`op_tab_${k}`, { n: k === "next" ? decisions.length : incidents.length })}
          </button>
        ))}
      </div>
      <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <section aria-labelledby="ops-area-h" className={`min-w-0 space-y-1 lg:col-start-1 lg:row-start-1 lg:block ${tab === "map" ? "" : "hidden"}`} data-testid="ops-area">
          <h2 id="ops-area-h" className="sr-only">{t("op_area_map", { area: area.name })}</h2>
          {surgeMap.note && surges.length > 0 && <p className="text-sm font-medium" data-testid="ops-surge-hidden">{t(surgeMap.note.key)}</p>}
          {floodOn && flood?.impact && <p className="rounded-md border border-line bg-surface px-3 py-2 text-sm font-medium" role="status" data-testid="ops-impact">{t(flood.impact.key, flood.impact.vars)}</p>}
          <div className="h-80 overflow-hidden rounded-md border border-line-strong lg:h-[58vh]" data-testid="ops-area-map" data-area={area.id}>
            <MapView key={area.id} area={area} mode="workspace" theme="dark" showHazards incidents={mapIncidents} missions={mapMissions} bases={bases} grid={gridData}
              surge={surgeMap.data} flood={flood?.cells ?? null} extent={flood?.extentGeometry ?? null} buildings={flood ? { levels: flood.cellLevels, extent: flood.extent } : null} three={three}
              layers={layers} selectedId={selected} onSelect={(id) => id && open(id)} />
          </div>
          <MapLegend layers={layers} onChange={setLayers} summary={gridSummary} three={three} onThree={setThree} />
          <FloodPanel area={area} grid={grid} on={floodOn} now={now} onView={setFlood} />
        </section>

        <aside className={`min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block ${tab === "next" || tab === "list" ? "" : "hidden"}`} aria-label={t("op_side_panel")}>
          <div className={`lg:block ${tab === "next" ? "" : "hidden"}`}>
            <DoNext decisions={decisions} surges={surges} byId={byId} teams={teams} busy={busy} onOpen={open} act={act} />
          </div>
          <nav aria-labelledby="ops-all-h" className={`lg:block ${tab === "list" ? "" : "hidden"}`}>
            <h2 id="ops-all-h" className="mb-2 font-semibold">{t("op_title")}</h2>
            {list && list.length === 0 && <p className="text-sm">{t("op_empty")}</p>}
            <ul className="space-y-2" data-testid="ops-list">
              {incidents.map((i) => {
                const p = i.priority ?? i.ai_suggested_priority;
                return (
                  <li key={i.id}>
                    <button type="button" aria-pressed={selected === i.id} onClick={() => open(i.id)} className={`w-full rounded-md border p-2 text-left text-sm ${selected === i.id ? "border-action bg-raised" : "border-line bg-surface hover:bg-raised"}`} data-testid="ops-item">
                      <span className="font-semibold">{t(`op_status_${i.status}`)}</span>
                      {i.priority ? <span> · {priorityText(i.priority)}</span> : p ? <span className="text-ink-muted"> · {t("op_ai_suggests", { priority: p })}</span> : null}
                      {i.reopened && <span className="ml-1 rounded-sm bg-warn-bg px-1 text-warn-ink">{t("op_reopened")}</span>}
                      <span className="block text-ink-muted">{noteOf(i.reports[0]?.note ?? null)}</span>
                      <span className="block text-xs text-ink-muted">#{short(i.id)} · {t("op_reports", { n: i.report_count })} · {ageText(i.updated_at, now)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        </aside>

        <section id="ops-detail" className={`min-w-0 space-y-4 lg:col-start-1 lg:row-start-2 lg:block ${tab === "details" ? "" : "hidden"}`} data-testid="ops-detail">
          {!view && <p className="text-sm text-ink-muted">{t("op_pick")}</p>}
          {view && (
            <>
              <div>
                <h2 id="ops-detail-h" tabIndex={-1} className="text-lg font-semibold outline-none">#{short(view.incident.id)} · {t(`op_status_${view.incident.status}`)}</h2>
                {byId.get(view.incident.id)?.location && <p className="text-sm tabular" data-testid="ops-location">{t("op_location", { lat: byId.get(view.incident.id)!.location!.lat.toFixed(5), lon: byId.get(view.incident.id)!.location!.lon.toFixed(5) })}</p>}
                <p className="text-sm">{view.incident.priority ? `${t("op_priority")}: ${view.incident.priority}` : t("op_priority_none")}</p>
                {view.incident.ai_suggested_priority && <p className="text-sm text-ink-muted" data-testid="ops-ai-priority">{t("op_ai_suggests", { priority: view.incident.ai_suggested_priority })}</p>}
                {view.incident.reopened && <p className="text-sm text-warn-ink">{t("op_reopened")}</p>}
              </div>
              {msg && <p className="rounded-md bg-danger-bg p-2 text-sm text-danger-ink" data-testid="ops-msg">{msg}</p>}

              <div>
                <h3 className="font-semibold">{t("op_reports", { n: view.reports.length })}</h3>
                <ul className="mt-2 space-y-2">
                  {view.reports.map((r) => (
                    <li key={r.id} className="rounded-md border border-line bg-surface p-2 text-sm" data-testid="ops-report">
                      <p>{r.note ?? "—"}</p>
                      <p className="text-xs text-ink-muted">#{short(r.id)} · {ageText(r.received_at, now)}{r.people ? ` · people ${r.people}` : ""}</p>
                      <p className="mt-1 text-xs">
                        {r.ai.status === "ok" ? t("op_ai", { type: r.ai.incident_type, priority: r.ai.priority, pct: Math.round(r.ai.confidence * 100) }) : r.ai.status === "unavailable" ? t("op_ai_unavailable", { reason: r.ai.failure_reason }) : t("op_ai_pending")}
                      </p>
                      {r.ai.status === "ok" && (
                        <details className="mt-1 rounded-md bg-raised p-2 text-xs" data-testid="ops-why">
                          <summary className="cursor-pointer font-medium">{t("op_why")}</summary>
                          <dl className="mt-1 space-y-1">
                            <div><dt className="font-medium">{t("op_why_summary")}</dt><dd>{r.ai.summary || t("op_none")}</dd></div>
                            <div><dt className="font-medium">{t("op_why_evidence")}</dt><dd>{r.ai.evidence.length ? <ul className="list-disc pl-4">{r.ai.evidence.map((e, i) => <li key={i}>&ldquo;{e}&rdquo;</li>)}</ul> : t("op_none")}</dd></div>
                            <div><dt className="font-medium">{t("op_why_uncertain")}</dt><dd>{r.ai.uncertainty.length ? <ul className="list-disc pl-4">{r.ai.uncertainty.map((e, i) => <li key={i}>{e}</li>)}</ul> : t("op_none")}</dd></div>
                            <div><dt className="font-medium">{t("op_why_missing")}</dt><dd>{r.ai.missing_information.length ? <ul className="list-disc pl-4">{r.ai.missing_information.map((e, i) => <li key={i}>{e}</li>)}</ul> : t("op_none")}</dd></div>
                            <div><dt className="font-medium">{t("op_why_next")}</dt><dd>{r.ai.recommended_human_action}</dd></div>
                            <div className="text-ink-muted">{t("op_why_meta", { pct: Math.round(r.ai.confidence * 100), provider: r.ai.provider, model: r.ai.model, prompt: r.ai.prompt_version ?? "" })}</div>
                          </dl>
                        </details>
                      )}
                      {r.kind === "sos" && (r.state === "acknowledged" ? (
                        <p className="mt-1 text-xs" data-testid="ops-acked">{t("op_acked")}</p>
                      ) : r.state === "received" ? (
                        <button type="button" className={`${btn} mt-1 mr-2`} disabled={busy} onClick={() => act(`/api/ops/reports/${r.id}/verify`, { state: "acknowledged" })} data-testid="ops-ack">
                          {t("op_ack")}
                        </button>
                      ) : null)}
                      {view.reports.length > 1 && (
                        <button type="button" className={`${btn} mt-1`} disabled={busy} onClick={() => act(`/api/ops/reports/${r.id}/unlink`, { expected_incident: view.incident.id })} data-testid="ops-unlink">
                          {t("op_unlink")}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              {view.suggestions.length > 0 && (
                <section aria-labelledby="ops-sugg-h" data-testid="ops-suggestions">
                  <h3 id="ops-sugg-h" className="font-semibold">{t("op_suggestions")}</h3>
                  <ul className="mt-2 space-y-2">
                    {view.suggestions.map((g) => (
                      <li key={g.id} className="rounded-md border border-line bg-surface p-2 text-sm" data-testid={`ops-sugg-${g.kind}`}>
                        <p>{g.kind === "link" ? t("op_sugg_link", { target: short(g.target_report_id ?? ""), from: short(g.target_incident_id ?? ""), report: short(g.report_id) }) : t("op_sugg_priority", { priority: g.value ?? "", current: view.incident.priority ?? "not set", report: short(g.report_id) })}</p>
                        {g.decision ? (
                          <p className="text-ink-muted">{t("op_sugg_decided", { decision: g.decision, user: g.decided_username ?? "", org: g.decided_organisation ?? "" })}</p>
                        ) : g.moot ? (
                          <p className="text-ink-muted">{t(g.kind === "link" ? "op_sugg_moot" : "op_sugg_moot_priority")}</p>
                        ) : (
                          <div className="mt-1 flex gap-2">
                            <button type="button" className={btn} disabled={busy} onClick={() => act(`/api/ops/suggestions/${g.id}/decision`, g.kind === "link" ? { decision: "accepted", expected_target_incident: g.target_incident_id } : { decision: "accepted", expected_priority: view.incident.priority })} data-testid="ops-sugg-accept">{t("op_sugg_accept")}</button>
                            <button type="button" className={btn} disabled={busy} onClick={() => act(`/api/ops/suggestions/${g.id}/decision`, { decision: "rejected" })} data-testid="ops-sugg-reject">{t("op_sugg_reject")}</button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section aria-labelledby="ops-missions-h" data-testid="ops-missions">
                <h3 id="ops-missions-h" className="font-semibold">{t("op_missions")}</h3>
                {view.missions.length === 0 && <p className="text-sm text-ink-muted">{t("op_missions_none")}</p>}
                <ul className="mt-2 space-y-2">
                  {view.missions.map((m) => {
                    const final = m.status === "completed" || m.status === "aborted";
                    return (
                      <li key={m.id} className="rounded-md border border-line bg-surface p-2 text-sm" data-testid="ops-mission">
                        <p className="font-medium">{t("op_mission_line", { team: teamShort(m.team), status: t(`ms_${m.status}`) })} <span className="rounded-sm bg-raised px-1 text-xs">{t("op_simulated")}</span></p>
                        <MissionSteps status={m.status} />
                        <p className="mt-1 text-ink-muted">{m.brief}</p>
                        <ol className="mt-1 space-y-0.5 text-xs" data-testid="ops-mission-history">
                          {m.updates.map((u, i) => (
                            <li key={i}>
                              {t(`ms_${u.to_status}`)} · {u.username}, {u.organisation} · {ageText(u.at, now)}
                              {u.rescued !== null && ` · ${t("op_rescued", { count: u.rescued, id: short(m.id), team: m.team })}`}
                              {u.note && u.to_status !== "requested" && <span className="block text-ink-muted">{u.note}</span>}
                            </li>
                          ))}
                        </ol>
                        {!final && (
                          <div className="mt-1 flex flex-wrap items-end gap-2">
                            {m.status === "completion_reported" && (
                              <button type="button" className={primary} disabled={busy} onClick={() => act(`/api/ops/missions/${m.id}/updates`, { to: "completed", expected_from: m.status })} data-testid="ops-mission-approve">{t("op_approve")}</button>
                            )}
                            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void act(`/api/ops/missions/${m.id}/updates`, { to: "aborted", expected_from: m.status, note: f.get("note") }); }}>
                              <label className="text-xs">{t("op_abort_reason")}<input name="note" required className={field} data-testid="ops-mission-abort-reason" /></label>
                              <button type="submit" className={btn} disabled={busy} data-testid="ops-mission-abort">{t("op_abort")}</button>
                            </form>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {(view.incident.status === "open" || view.incident.status === "verified" || view.incident.status === "in_response") && teams.length > 0 && (
                  <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget; void act(`/api/ops/incidents/${view.incident.id}/missions`, { team: f.get("team"), brief: f.get("brief") }).then((ok) => ok && form.reset()); }} aria-label={t("op_request_team")}>
                    <label className="text-sm">{t("op_request_team_label")}
                      <select name="team" className={field} defaultValue={suggestTeam(teams, byId.get(view.incident.id)?.location ?? null)?.name} key={view.incident.id} data-testid="ops-mission-team">
                        {teams.map((tm) => <option key={tm.name} value={tm.name}>{tm.name} ({tm.active_missions})</option>)}
                      </select>
                    </label>
                    <label className="text-sm">{t("op_request_brief")}<input name="brief" required maxLength={500} className={field} data-testid="ops-mission-brief" /></label>
                    <button type="submit" className={btn} disabled={busy} data-testid="ops-mission-request">{t("op_request_save")}</button>
                  </form>
                )}
              </section>

              <section aria-labelledby="ops-people-h" data-testid="ops-people">
                <h3 id="ops-people-h" className="font-semibold">{t("op_people")}</h3>
                <p className="text-xs text-ink-muted">{t("op_people_note")}</p>
                {view.people.length === 0 && <p className="mt-1 text-sm">{t("op_people_none")}</p>}
                <ul className="mt-2 space-y-2">
                  {view.people.map((p) => (
                    <li key={p.condition} className="rounded-md border border-line bg-surface p-2 text-sm" data-testid={`ops-people-${p.condition}`}>
                      <p className="font-medium">
                        {t(`op_cond_${p.condition}`)}
                        {p.conflict && <span className="ml-2 rounded-sm bg-warn-bg px-1 text-xs text-warn-ink" data-testid="ops-conflict">{t("op_conflict_flag")}</span>}
                      </p>
                      <p>{p.sources.map((s) => (s.kind === "mission" ? `${t("op_rescued", { count: rangeLabel(s.min, s.max), id: short(s.sourceId), team: s.team ?? "" })} · ${t(s.mission_status === "completed" ? "op_rescued_approved" : s.mission_status === "aborted" ? "op_rescued_aborted" : "op_rescued_pending")}` : s.min === null ? t("op_reported_unknown", { id: short(s.sourceId) }) : t("op_reported", { count: rangeLabel(s.min, s.max), id: short(s.sourceId) }))).join(" · ")}</p>
                      {p.condition !== "rescued" && <p className={p.verified ? "font-medium" : "text-ink-muted"}>
                        {p.verified ? t("op_verified_count", { count: rangeLabel(p.verified.min, p.verified.max), user: p.verified.username, org: p.verified.organisation, age: ageText(p.verified.at, now) }) : t("op_not_verified")}
                      </p>}
                      {p.verified?.note && <p className="text-ink-muted">{p.verified.note}</p>}
                    </li>
                  ))}
                </ul>
                {view.incident.status !== "merged" && (
                  <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const max = String(f.get("max") ?? "").trim(); void act(`/api/ops/incidents/${view.incident.id}/people`, { condition: f.get("condition"), min: Number(f.get("min")), max: max === "" ? null : Number(max), note: f.get("note") || null }); }} aria-label={t("op_verify_count")}>
                    <label className="text-sm">{t("op_count_condition")}
                      <select name="condition" className={field} defaultValue="possibly_trapped" data-testid="ops-count-condition">
                        {(["possibly_trapped", "injured", "needs_help"] as const).map((c) => <option key={c} value={c}>{t(`op_cond_${c}`)}</option>)}
                      </select>
                    </label>
                    <label className="text-sm">{t("op_count_min")}<input name="min" type="number" min={0} max={100000} step={1} required className={`${field} w-24`} data-testid="ops-count-min" /></label>
                    <label className="text-sm">{t("op_count_max")}<input name="max" type="number" min={0} max={100000} step={1} className={`${field} w-24`} data-testid="ops-count-max" /></label>
                    <label className="text-sm">{t("op_count_note")}<input name="note" className={field} data-testid="ops-count-note" /></label>
                    <button type="submit" className={btn} disabled={busy} data-testid="ops-count-save">{t("op_count_save")}</button>
                  </form>
                )}
              </section>

              {view.incident.status !== "merged" && (
                <form className="space-y-1" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const pick = others.find((o) => o.id === f.get("report")); if (pick) void act(`/api/ops/incidents/${view.incident.id}/link`, { report_id: pick.id, expected_from: pick.incident }); }}>
                  <label htmlFor="link-report" className="block text-sm font-semibold">{t("op_link_label")}</label>
                  <select id="link-report" name="report" className={field} defaultValue="" data-testid="ops-link-select">
                    <option value="" disabled>{t("op_link_choose")}</option>
                    {others.map((o) => (
                      <option key={o.id} value={o.id}>#{short(o.incident)} · {noteOf(o.note)}</option>
                    ))}
                  </select>
                  <button type="submit" className={btn} disabled={busy} data-testid="ops-link">{t("op_link")}</button>
                </form>
              )}

              <div className="flex flex-wrap items-end gap-3">
                {view.incident.status === "open" && (
                  <form className="space-y-1" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void act(`/api/ops/incidents/${view.incident.id}/verify`, { what: f.get("what"), how: f.get("how"), expected_from: "open" }); }}>
                    <label className="block text-sm">{t("op_verify_what")}<input name="what" required className={field} data-testid="ops-verify-what" /></label>
                    <label className="block text-sm">{t("op_verify_how")}<input name="how" required className={field} data-testid="ops-verify-how" /></label>
                    <button type="submit" className={primary} disabled={busy} data-testid="ops-verify">{t("op_verify")}</button>
                  </form>
                )}
                {(view.incident.status === "open" || view.incident.status === "verified") && (
                  <form className="space-y-1" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void act(`/api/ops/incidents/${view.incident.id}/status`, { to: "dismissed", expected_from: view.incident.status, note: f.get("note") }); }}>
                    <label className="block text-sm">{t("op_dismiss_reason")}<input name="note" required className={field} /></label>
                    <button type="submit" className={btn} disabled={busy}>{t("op_dismiss")}</button>
                  </form>
                )}
                {view.incident.status === "in_response" && <button type="button" className={btn} disabled={busy} onClick={() => act(`/api/ops/incidents/${view.incident.id}/status`, { to: "resolved", expected_from: "in_response", note: null })}>{t("op_resolve")}</button>}
                {(view.incident.status === "resolved" || view.incident.status === "dismissed") && <button type="button" className={btn} disabled={busy} onClick={() => act(`/api/ops/incidents/${view.incident.id}/status`, { to: "closed", expected_from: view.incident.status, note: null })}>{t("op_close")}</button>}
                {view.incident.status !== "merged" && (
                  <label className="text-sm">
                    {t("op_priority")}
                    <select className={field} value={view.incident.priority ?? ""} disabled={busy} onChange={(e) => e.target.value && act(`/api/ops/incidents/${view.incident.id}/priority`, { priority: e.target.value })} data-testid="ops-priority">
                      <option value="" disabled>—</option>
                      {["urgent", "high", "medium", "low"].map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </label>
                )}
              </div>

              <div>
                <h3 className="font-semibold">{t("op_timeline")}</h3>
                <ol className="mt-2 space-y-1 text-sm" data-testid="ops-timeline">
                  {view.timeline.map((e) => (
                    <li key={e.id} className="border-l-2 border-line pl-2">
                      <span className="font-medium">{t(`op_ev_${e.type}`)}</span>
                      {e.type === "count_verified" && e.from_value ? ` (${t(`op_cond_${e.from_value}`)}: ${e.to_value})` : (e.type === "suggestion_accepted" || e.type === "suggestion_rejected") && e.to_value ? ` (${e.from_value === "link" ? `link: report #${short(e.to_value)}` : `priority: ${e.to_value}`})` : e.to_value && e.type !== "report_linked_in" && e.type !== "report_linked_out" && e.type !== "incident_opened" ? ` (${e.from_value ? `${e.from_value} → ` : ""}${e.to_value})` : ""}
                      {" · "}
                      {e.username ? `${e.username}, ${e.organisation}` : e.actor_kind === "citizen" ? t("op_citizen") : t("op_system")}
                      {" · "}
                      <span className="text-ink-muted">{ageText(e.at, now)}</span>
                      {e.report_id && <span className="text-ink-muted"> · report #{short(e.report_id)}</span>}
                      {e.note && <span className="block text-ink-muted">{e.note}</span>}
                    </li>
                  ))}
                </ol>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

// S8 part 2: one legend entry and one switch per layer. The layers stay separate; nothing is merged into one score.
function MapLegend({ layers, onChange, summary, three, onThree }: { layers: Layers; onChange: (l: Layers) => void; summary: string; three: boolean; onThree: (v: boolean) => void }) {
  const row = (key: keyof Layers, swatch: React.ReactNode, text: string) => (
    <li className="flex items-start gap-2">
      <input id={`layer-${key}`} type="checkbox" className="mt-1 h-5 w-5" checked={!!layers[key]} onChange={(e) => onChange({ ...layers, [key]: e.target.checked })} data-testid={`layer-${key}`} />
      <label htmlFor={`layer-${key}`} className="flex items-start gap-2">
        <span aria-hidden="true" className="mt-1 inline-flex h-4 w-6 shrink-0 items-center justify-center">{swatch}</span>
        <span>{text}</span>
      </label>
    </li>
  );
  return (
    <fieldset className="rounded-md border border-line bg-surface p-3 text-sm" data-testid="ops-legend">
      <legend className="px-1 font-semibold">{t("op_legend_title")}</legend>
      <ul className="grid gap-2 sm:grid-cols-2">
        {row("grid", <span className="h-4 w-6 border border-dashed border-ink-muted bg-ink/20" />, t("op_legend_grid"))}
        {row("incidents", <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--qs-p-urgent)] text-xs text-ink">{priorityLetter("urgent")}</span>, t("op_legend_incidents"))}
        {row("hazards", <span className="h-1 w-6 border-t-4 border-dashed" style={{ borderColor: HAZARD_COLOR }} />, t("op_legend_hazards"))}
        {row("missions", <span className="h-3 w-3 rounded-full border-2 border-ink" />, t("op_legend_missions"))}
        {row("landmarks", <span className="rounded-sm bg-ink px-1 text-xs text-canvas">{t("op_legend_landmark_swatch")}</span>, t("op_legend_landmarks"))}
        {row("surge", <span className="h-4 w-6 rounded-sm border-2" style={{ borderColor: "var(--qs-p-urgent)" }} />, t("su_legend"))}
        {row("flood", <span className="h-4 w-6 rounded-sm" style={{ background: `linear-gradient(90deg, ${FLOOD_COLORS.low}, ${FLOOD_COLORS.very_high})` }} />, t("fl_legend"))}
        {row("extent", <span className="h-4 w-6 rounded-sm border border-[#93c5fd]" style={{ background: EXTENT_COLOR, opacity: 0.7 }} />, t("fm_legend_extent"))}
        {row("buildings", <span className="h-4 w-6 rounded-sm" style={{ background: `linear-gradient(90deg, ${FLOOD_COLORS.low}, ${FLOOD_COLORS.very_high})`, outline: "1px solid currentColor" }} />, t("fm_legend_buildings"))}
      </ul>
      {layers.buildings && (
        <label className="mt-2 flex min-h-11 items-center gap-2 font-medium">
          <input type="checkbox" className="h-5 w-5" checked={three} onChange={(e) => onThree(e.target.checked)} data-testid="layer-3d" />
          {t("fm_3d")}
        </label>
      )}
      <p className="mt-2 font-semibold" data-testid="ops-flood-warning">{t("fl_not_safe")}</p>
      <p className="mt-2 font-semibold" data-testid="ops-grid-warning">{GRID_LEGEND_NO_REPORTS}</p>
      <p className="mt-1" data-testid="ops-grid-summary">{summary}</p>
      <p className="mt-1 text-xs text-ink-muted">{t("op_legend_grid_limit")} {t("op_map_note")}</p>
    </fieldset>
  );
}

// "Do this next": the decisions waiting, in order (src/lib/board.ts), each with its why, the AI's part labelled AI, and
// one button. Requesting a team pre-selects the nearest free SIMULATED team; the coordinator confirms.
function DoNext({ decisions, surges, byId, teams, busy, onOpen, act }: { decisions: Decision[]; surges: SurgeCard[]; byId: Map<string, Listed>; teams: Team[]; busy: boolean; onOpen: (id: string) => void; act: (url: string, body: unknown) => Promise<boolean> }) {
  const [requesting, setRequesting] = useState<string | null>(null); // incident id with the request form open
  // After an action the card leaves the list; keep keyboard focus on the list, not the page body.
  const done = (ok: boolean) => { if (ok) { setRequesting(null); requestAnimationFrame(() => document.getElementById("ops-next-h")?.focus()); } };
  return (
    <section aria-labelledby="ops-next-h" data-testid="ops-next">
      <h2 id="ops-next-h" tabIndex={-1} className="font-semibold outline-none">{t("op_next_title")}</h2>
      <p className="text-xs text-ink-muted">{t("op_next_note")}</p>
      {decisions.length === 0 && surges.length === 0 && <p className="mt-2 text-sm" data-testid="ops-next-none">{t("op_next_none")}</p>}
      {surges.length > 0 && (
        // M-E: surges first. A signal, not a decision taken: the button only opens the latest report's incident.
        <ol className="mt-2 space-y-2" aria-label={t("su_legend")}>
          {surges.map((s) => (
            <li key={s.cell} className="rounded-lg border-2 bg-surface p-4 text-sm shadow-sm" style={{ borderColor: "var(--qs-p-urgent)" }} data-testid="ops-surge-card">
              <p className="text-base font-semibold">{t("su_card", { n: s.n })}</p>
              <p className="mt-1">{t("su_why", { cell: s.cell, expected: s.expected })}</p>
              <p className="mt-1 text-xs text-ink-muted">{t("su_rule", SURGE_RULE_VARS)}</p>
              {s.latest_incident && <button type="button" className="mt-3 min-h-12 w-full rounded-md bg-action px-3 py-2 font-semibold text-action-ink" onClick={() => onOpen(s.latest_incident!)} data-testid="ops-surge-open">{t("su_open")}</button>}
            </li>
          ))}
        </ol>
      )}
      <ol className="mt-2 space-y-2">
        {decisions.map((d) => {
          const i = byId.get(d.incidentId);
          if (!i) return null;
          const why = [t(d.reports === 1 ? "op_next_report_one" : "op_next_reports", { n: d.reports }), t(d.sources === 1 ? "op_next_source_one" : "op_next_sources", { n: d.sources }), d.conflict ? t("op_next_conflict") : null, waitingText(d.waitingMin)].filter(Boolean).join(" · ");
          const suggestion = d.action.kind === "request_mission" ? suggestTeam(teams, i.location) : null;
          const base = suggestion ? teams.find((x) => x.name === suggestion.name)?.base : null;
          const missionId = d.action.kind === "approve_completion" ? d.action.missionId : null;
          return (
            <li key={d.incidentId} className="rounded-lg border border-line bg-surface p-4 text-sm shadow-sm" data-testid="ops-next-card" data-action={d.action.kind}>
              <p className="flex items-center gap-2 text-base font-semibold">
                <span aria-hidden="true" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm text-ink" style={{ background: priorityColor(d.priority) }}>{priorityLetter(d.priority)}</span>
                <span>{priorityText(d.priority)}{d.priorityByAi ? ` (${t("op_ai_suggested")})` : ""}</span>
                <span className="ml-auto text-xs font-normal text-ink-muted">#{short(d.incidentId)}</span>
              </p>
              <p className="mt-2 text-base">{noteOf(i.reports[0]?.note ?? null)}</p>
              <p className="mt-1 font-medium text-ink-muted" data-testid="ops-next-why">{why}</p>
              {d.pendingSuggestions > 0 && d.action.kind !== "decide_suggestion" && <p className="mt-1 text-xs" data-testid="ops-next-pending">{t("op_next_pending_sugg", { n: d.pendingSuggestions })}</p>}
              <p className="mt-2 rounded-md border border-line bg-raised px-2 py-1.5 text-xs" data-testid="ops-next-ai">
                {d.ai?.status === "ok" ? t("op_next_ai", { pct: Math.round((d.ai.confidence ?? 0) * 100), doubts: d.ai.uncertainty.length ? `${d.ai.uncertainty[0]}${d.ai.uncertainty.length > 1 ? ` ${t("op_next_more_doubts", { n: d.ai.uncertainty.length - 1 })}` : ""}` : t("op_none") }) : d.ai?.status === "unavailable" ? t("op_next_ai_unavailable") : t("op_next_ai_pending")}
              </p>
              <div className="mt-3">
                {d.action.kind === "approve_completion" ? (
                  <button type="button" className={wide} disabled={busy} onClick={() => void act(`/api/ops/missions/${missionId}/updates`, { to: "completed", expected_from: "completion_reported" }).then(done)} data-testid="ops-next-do">{busy ? t("op_saving") : t("op_next_do_approve")}</button>
                ) : d.action.kind === "request_mission" ? (
                  requesting === d.incidentId ? (
                    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void act(`/api/ops/incidents/${d.incidentId}/missions`, { team: f.get("team"), brief: f.get("brief") }).then(done); }} aria-label={t("op_request_team")} data-testid="ops-next-request">
                      <label className="block text-sm">{t("op_request_team_label")}
                        <select name="team" className={field} defaultValue={suggestion?.name} data-testid="ops-next-team">
                          {teams.map((tm) => <option key={tm.name} value={tm.name}>{teamShort(tm.name)} · {t("op_simulated")}{tm.active_missions ? ` · ${t("op_team_busy")}` : ""}</option>)}
                        </select>
                      </label>
                      {suggestion && <p className="text-xs" data-testid="ops-next-suggested">{t("op_next_suggested", { team: `${teamShort(suggestion.name)} · ${t("op_simulated")}` })}{suggestion.distance_m !== null && base ? ` · ${t("op_next_distance", { m: suggestion.distance_m, base: base.label })}` : ""}</p>}
                      {!suggestion && <p className="text-xs text-warn-ink">{t("op_next_no_free_team")}</p>}
                      <label className="block text-sm">{t("op_request_brief")}<input name="brief" required maxLength={500} defaultValue={t("op_next_brief")} className={field} data-testid="ops-next-brief" /></label>
                      <div className="flex gap-2">
                        <button type="submit" className={`${wide} flex-1`} disabled={busy} data-testid="ops-next-confirm">{busy ? t("op_saving") : t("op_request_save")}</button>
                        <button type="button" className={btn} onClick={() => setRequesting(null)}>{t("op_cancel")}</button>
                      </div>
                    </form>
                  ) : (
                    <button type="button" className={wide} disabled={busy || teams.length === 0} onClick={() => setRequesting(d.incidentId)} data-testid="ops-next-do">{t("op_next_do_request")}</button>
                  )
                ) : (
                  <button type="button" className={wide} onClick={() => onOpen(d.incidentId)} data-testid="ops-next-do">{t(`op_next_do_${d.action.kind}`)}</button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
