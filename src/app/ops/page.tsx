"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AREAS, areaOrDefault } from "@/lib/areas";
import { ageText } from "@/lib/incident-view";
import { rangeLabel } from "@/lib/people";
import { uiText } from "@/lib/strings";

// S2: the coordinator's incident page (minimal). A client-fetched shell: the HTML holds no report data, everything
// comes from /api/ops/* with the session cookie (SPEC §4). S8 turns this into the map-first command view.
// AI output is always labelled as an advisory suggestion; every human action in the history shows a name and an
// organisation. Nothing here decides anything by itself.

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const MapView = dynamic(() => import("../map/MapView"), { ssr: false, loading: () => <div className="h-full w-full bg-canvas" /> });
const AREA_KEY = "qs_ops_area"; // this browser's last chosen area (a convenience; nothing else depends on it)

type Status = "open" | "verified" | "dismissed" | "in_response" | "resolved" | "closed" | "merged";
type Listed = { id: string; status: Status; priority: string | null; ai_suggested_priority: string | null; reopened: boolean; updated_at: string; report_count: number; reports: { id: string; note: string | null; received_at: string }[] };
type Ai = { status: "ok"; incident_type: string; priority: string; confidence: number; summary: string; evidence: string[]; uncertainty: string[]; missing_information: string[]; recommended_human_action: string; provider: string; model: string; prompt_version?: string } | { status: "unavailable"; failure_reason: string } | { status: "pending" };
type Ev = { id: number; type: string; actor_kind: string; username: string | null; organisation: string | null; from_value: string | null; to_value: string | null; note: string | null; at: string; report_id: string | null };
type Source = { kind: "report" | "mission"; sourceId: string; min: number | null; max: number | null; at: string; team?: string; mission_status?: string };
type MissionUpdate = { from_status: string | null; to_status: string; rescued: number | null; note: string | null; username: string; organisation: string; at: string };
type Mission = { id: string; team: string; status: string; brief: string; updates: MissionUpdate[] };
type Team = { name: string; active_missions: number };
type Verified = { min: number; max: number | null; username: string; organisation: string; at: string; note: string | null };
type People = { condition: "possibly_trapped" | "injured" | "needs_help" | "rescued"; sources: Source[]; conflict: boolean; verified: Verified | null }[];
type Sugg = { id: number; kind: "link" | "priority"; report_id: string; target_report_id: string | null; target_incident_id: string | null; value: string | null; decision: "accepted" | "rejected" | null; decided_username: string | null; decided_organisation: string | null; moot: boolean };
type View = { missions: Mission[]; suggestions: Sugg[]; people: People; incident: Listed & { created_at: string }; reports: { id: string; kind: string; state: string; note: string | null; received_at: string; situation: string | null; people: string | null; ai: Ai }[]; timeline: Ev[] };

const btn = "min-h-11 rounded-md border border-line-strong px-3 text-sm hover:bg-raised disabled:opacity-60";
const primary = "min-h-11 rounded-md bg-action px-3 text-sm font-semibold text-action-ink disabled:opacity-60";
const field = "mt-1 w-full rounded-md border border-line-strong bg-raised px-2 py-1.5 text-sm text-ink";
const short = (id: string) => id.slice(0, 8);
const noteOf = (n: string | null) => (n && n.length > 60 ? n.slice(0, 60) + "…" : n ?? "—");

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
  // S8a: the area shown on the map. Old Dhaka by default; the choice is remembered in this browser only.
  const [areaId, setAreaId] = useState<string>(() => areaOrDefault(null).id);
  useEffect(() => {
    try {
      setAreaId(areaOrDefault(localStorage.getItem(AREA_KEY)).id);
    } catch {
      // storage blocked: keep the default
    }
  }, []);
  const area = areaOrDefault(areaId);
  function chooseArea(id: string) {
    setAreaId(areaOrDefault(id).id);
    try {
      localStorage.setItem(AREA_KEY, id);
    } catch {
      // not remembered; the choice still applies now
    }
  }
  const now = Date.now();

  const loadList = useCallback(async () => {
    const res = await fetch("/api/ops/incidents", { cache: "no-store" }).catch(() => null);
    if (!res) return;
    if (res.status === 401) return setGate("signin");
    if (res.status === 403) return setGate("forbidden");
    if (res.ok) setList(((await res.json()) as { incidents: Listed[] }).incidents);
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
  useEffect(() => {
    fetch("/api/ops/teams", { cache: "no-store" })
      .then(async (r) => r.ok && setTeams(((await r.json()) as { teams: Team[] }).teams))
      .catch(() => {});
  }, [view]);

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

  if (gate !== "ok") {
    return (
      <main className="mx-auto max-w-md p-6 text-ink">
        <p>{gate === "signin" ? t("op_sign_in") : t("op_forbidden")}</p>
        <Link href="/login" className="text-focus underline">{t("lg_title")}</Link>
      </main>
    );
  }

  const others = (list ?? []).filter((i) => i.id !== selected).flatMap((i) => i.reports.map((r) => ({ ...r, incident: i.id })));

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-2">
        <h1 className="text-lg font-bold">{t("op_title")}</h1>
        <Link href="/login" className="text-sm text-focus underline">{t("op_account")}</Link>
      </header>
      <section aria-labelledby="ops-area-h" className="space-y-2 px-4 pt-4" data-testid="ops-area">
        <div className="flex flex-wrap items-end gap-3">
          <h2 id="ops-area-h" className="sr-only">{t("op_area_map", { area: area.name })}</h2>
          <label className="text-sm font-semibold">
            {t("op_area")}
            <select value={area.id} onChange={(e) => chooseArea(e.target.value)} className="mt-1 block min-h-11 rounded-md border border-line-strong bg-raised px-3 py-2 text-base text-ink" data-testid="ops-area-select">
              {AREAS.map((a) => <option key={a.id} value={a.id}>{a.name_bn ? `${a.name} · ${a.name_bn}` : a.name}</option>)}
            </select>
          </label>
          <p className="text-xs text-ink-muted">{t("op_area_note")}</p>
        </div>
        <div className="h-72 overflow-hidden rounded-md border border-line-strong" data-testid="ops-area-map" data-area={area.id}>
          <MapView key={area.id} area={area} mode="workspace" showHazards />
        </div>
      </section>
      <div className="grid gap-4 p-4 lg:grid-cols-[22rem_1fr]">
        <nav aria-label={t("op_title")}>
          {list && list.length === 0 && <p className="text-sm">{t("op_empty")}</p>}
          <ul className="space-y-2" data-testid="ops-list">
            {(list ?? []).map((i) => (
              <li key={i.id}>
                <button type="button" aria-pressed={selected === i.id} onClick={() => setSelected(i.id)} className={`w-full rounded-md border p-2 text-left text-sm ${selected === i.id ? "border-action bg-raised" : "border-line bg-surface hover:bg-raised"}`} data-testid="ops-item">
                  <span className="font-semibold">{t(`op_status_${i.status}`)}</span>
                  {i.priority ? <span> · {i.priority}</span> : i.ai_suggested_priority ? <span className="text-ink-muted"> · {t("op_ai_suggests", { priority: i.ai_suggested_priority })}</span> : null}
                  {i.reopened && <span className="ml-1 rounded-sm bg-warn-bg px-1 text-warn-ink">{t("op_reopened")}</span>}
                  <span className="block text-ink-muted">{noteOf(i.reports[0]?.note ?? null)}</span>
                  <span className="block text-xs text-ink-muted">#{short(i.id)} · {t("op_reports", { n: i.report_count })} · {ageText(i.updated_at, now)}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <section aria-live="polite" className="space-y-4" data-testid="ops-detail">
          {!view && <p className="text-sm text-ink-muted">{t("op_pick")}</p>}
          {view && (
            <>
              <div>
                <h2 className="text-lg font-semibold">#{short(view.incident.id)} · {t(`op_status_${view.incident.status}`)}</h2>
                <p className="text-sm">{view.incident.priority ? `${t("op_priority")}: ${view.incident.priority}` : t("op_priority_none")}</p>
                {view.incident.ai_suggested_priority && <p className="text-sm text-ink-muted" data-testid="ops-ai-priority">{t("op_ai_suggests", { priority: view.incident.ai_suggested_priority })}</p>}
                {view.incident.reopened && <p className="text-sm text-warn-ink">{t("op_reopened")}</p>}
              </div>
              {msg && <p role="alert" className="rounded-md bg-danger-bg p-2 text-sm text-danger-ink" data-testid="ops-msg">{msg}</p>}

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
                        <p className="font-medium">{t("op_mission_line", { team: m.team, status: t(`ms_${m.status}`) })}</p>
                        <p className="text-ink-muted">{m.brief}</p>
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
                      <select name="team" className={field} data-testid="ops-mission-team">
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
