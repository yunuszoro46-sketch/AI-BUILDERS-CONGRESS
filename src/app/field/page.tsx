"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ageText } from "@/lib/incident-view";
import { uiText } from "@/lib/strings";
import LastUpdate from "../components/LastUpdate";
import MissionSteps from "../components/MissionSteps";
import TeamTools, { type ToolMission } from "./TeamTools";

// S6: the field responder's page. Phone first: one card per mission of the signed-in responder's team, the incident
// context a team needs on site (what reporters said, where, the people bucket), one big button for the next step, and the
// history. The server decides what this person may see and do (missions.ts); this page only shows it. A client-fetched
// shell: the HTML holds no mission data. Teams and places are simulated. S8b: while en route the team may share this
// phone's position (a switch) or run the SIMULATED demo walk; a person nearby may signal, and the card says so.

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
// S8b: the completion button names the count as it is typed ("Found: 2 people").
const foundLabel = (raw: string | undefined) => {
  const n = raw && /^\d+$/.test(raw) ? Number(raw) : null;
  return n === null ? t("fd_do_found") : n === 1 ? t("fd_do_found_1") : t("fd_do_found_n", { n });
};
type Update = { from_status: string | null; to_status: string; rescued: number | null; note: string | null; username: string; organisation: string; at: string };
type Mission = {
  id: string; team: string; status: string; brief: string; next: string | null; updated_at: string;
  incident: { id: string; status: string; reports: { note: string | null; lat: number; lon: number; people: string | null; situation: string | null; received_at: string }[] };
  updates: Update[];
} & Pick<ToolMission, "position" | "signal" | "base">;
type Who = { kind: string; team: string | null };

// UI pass: big targets for gloved, hurried hands; the next step is one large button.
const big = "min-h-16 w-full rounded-lg bg-action px-4 text-xl font-bold text-action-ink disabled:opacity-60";
const field = "mt-1 min-h-12 w-full rounded-md border border-line-strong bg-raised px-3 py-2 text-lg text-ink";

export default function FieldPage() {
  const [who, setWho] = useState<Who | null | undefined>(undefined);
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [msg, setMsg] = useState<{ id: string; text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [asOf, setAsOf] = useState<number | null>(null); // when the list last loaded
  const [refreshFailed, setRefreshFailed] = useState(false);
  // Cards whose status changed under the person (another device, the coordinator): their button pauses briefly, so a tap
  // meant for the old step does not land on the new one.
  const [changed, setChanged] = useState<Record<string, true>>({});
  const seen = useRef<Map<string, string>>(new Map());
  const own = useRef<string | null>(null); // the mission this page just moved itself
  const [found, setFound] = useState<Record<string, string>>({}); // the count typed on each card, shown on its button
  const now = Date.now();

  const load = useCallback(async () => {
    const res = await fetch("/api/ops/missions", { cache: "no-store" }).catch(() => null);
    if (res?.status === 401) return setWho(null);
    if (!res?.ok) return setRefreshFailed(true);
    const list = ((await res.json()) as { missions: Mission[] }).missions;
    const moved = list.filter((m) => seen.current.has(m.id) && seen.current.get(m.id) !== m.status && m.id !== own.current).map((m) => m.id);
    seen.current = new Map(list.map((m) => [m.id, m.status]));
    own.current = null;
    if (moved.length) {
      setChanged((c) => ({ ...c, ...Object.fromEntries(moved.map((id) => [id, true as const])) }));
      setTimeout(() => setChanged((c) => Object.fromEntries(Object.entries(c).filter(([id]) => !moved.includes(id)))), 3000);
    }
    setMissions(list);
    setAsOf(Date.now());
    setRefreshFailed(false);
  }, []);

  useEffect(() => {
    fetch("/api/session", { cache: "no-store" })
      .then(async (r) => setWho(r.ok ? ((await r.json()) as { actor: Who }).actor : null))
      .catch(() => setWho(null));
    void load();
    const timer = setInterval(load, 5000); // S8b: a person's signal shows within about 5 s
    return () => clearInterval(timer);
  }, [load]);

  async function step(m: Mission, formEl: HTMLFormElement) {
    if (busy || !m.next || changed[m.id]) return;
    setBusy(true);
    setMsg(null);
    const form = new FormData(formEl);
    const rescuedRaw = String(form.get("rescued") ?? "").trim();
    const body = { to: m.next, expected_from: m.status, note: (form.get("note") as string | null) || null, rescued: m.next === "completion_reported" && rescuedRaw !== "" ? Number(rescuedRaw) : null };
    try {
      const res = await fetch(`/api/ops/missions/${m.id}/updates`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => ({}))) as { reason?: string };
      if (res.ok) {
        own.current = m.id;
        formEl.reset();
        setMsg({ id: m.id, text: t("fd_done"), ok: true });
      }
      else setMsg({ id: m.id, text: res.status === 409 && /reload/.test(j.reason ?? "") ? t("fd_stale") : t("fd_failed", { reason: j.reason ?? String(res.status) }), ok: false });
    } catch {
      setMsg({ id: m.id, text: t("fd_failed", { reason: "network" }), ok: false });
    }
    await load();
    setBusy(false);
  }

  if (who === null) {
    return (
      <main className="mx-auto max-w-md p-6 text-ink">
        <p>{t("fd_sign_in")}</p>
        <Link href="/login" className="text-focus underline">{t("lg_title")}</Link>
      </main>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="border-b border-line bg-surface px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-bold">{t("fd_title")}</h1>
          <Link href="/login" className="text-sm text-focus underline">{t("op_account")}</Link>
        </div>
        {who?.team && <p className="text-sm">{t("fd_team", { team: who.team })}</p>}
        <p className="mt-1 rounded-md bg-warn-bg p-2 text-xs text-warn-ink">{t("fd_simulated")}</p>
        {who?.kind === "coordinator" && <p className="mt-1 text-xs text-ink-muted">{t("fd_coordinator")}</p>}
        <div className="mt-1"><LastUpdate at={asOf} failed={refreshFailed} /></div>
      </header>
      <main className="mx-auto max-w-xl space-y-4 p-4">
        {who !== undefined && missions === null && !refreshFailed && <p className="text-sm text-ink-muted" data-testid="field-loading">{t("fd_loading")}</p>}
        {refreshFailed && (
          <p role="alert" className="rounded-md bg-warn-bg p-2 text-sm text-warn-ink" data-testid="field-stale">
            {asOf ? t("fd_stale_data", { age: ageText(new Date(asOf).toISOString(), now) }) : t("fd_load_failed")}
          </p>
        )}
        {missions && missions.length === 0 && <p data-testid="field-none">{t("fd_none")}</p>}
        {(missions ?? []).map((m) => {
          const where = m.incident.reports[0];
          return (
            <article key={m.id} className="space-y-3 rounded-lg border border-line bg-surface p-4" data-testid="field-mission">
              <header>
                <p className="text-sm text-ink-muted">{m.team}</p>
                <h2 className="text-xl font-bold">{t(`ms_${m.status}`)}</h2>
                <MissionSteps status={m.status} />
                <p>{m.brief}</p>
                <p className="text-sm text-ink-muted" data-testid="field-incident">{t("fd_incident", { id: m.incident.id.slice(0, 8), status: t(`op_status_${m.incident.status}`) })}</p>
              </header>
              {changed[m.id] && <p role="status" className="rounded-md bg-warn-bg p-2 text-sm text-warn-ink" data-testid="field-changed">{t("fd_changed", { status: t(`ms_${m.status}`) })}</p>}

              {m.incident.reports.length > 0 && <section className="space-y-1 text-sm">
                <h3 className="font-semibold">{t("fd_reports")}</h3>
                <ul className="list-disc pl-5">
                  {m.incident.reports.map((r, i) => <li key={i}>{r.situation && <strong>{t(`cat_${r.situation}`)}: </strong>}{r.note ?? "—"} <span className="text-ink-muted">({ageText(r.received_at, now)})</span></li>)}
                </ul>
                {where && <p className="tabular">{t("fd_where", { lat: where.lat.toFixed(5), lon: where.lon.toFixed(5) })}</p>}
                {m.incident.reports.some((r) => r.people) && <p>{t("fd_people", { people: m.incident.reports.map((r) => r.people ?? "?").join(" · ") })}</p>}
              </section>}

              <TeamTools m={m} now={now} />

              {msg?.id === m.id && <p role={msg.ok ? "status" : "alert"} className={`rounded-md p-2 text-sm ${msg.ok ? "bg-raised" : "bg-danger-bg text-danger-ink"}`} data-testid="field-msg">{msg.text}</p>}

              {m.next ? (
                <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void step(m, e.currentTarget); }}>
                  {m.next === "completion_reported" && (
                    <label className="block text-lg font-semibold">{t("fd_found")}
                      <input name="rescued" type="number" inputMode="numeric" min={0} max={10000} step={1} required className={field} value={found[m.id] ?? ""} onChange={(e) => setFound((f) => ({ ...f, [m.id]: e.target.value }))} data-testid="field-rescued" />
                    </label>
                  )}
                  <label className="block text-base">{t("fd_note")}<input name="note" className={field} data-testid="field-note" /></label>
                  <button type="submit" className={big} disabled={busy || !!changed[m.id]} data-testid="field-next">{m.next === "completion_reported" ? foundLabel(found[m.id]) : t(`fd_do_${m.next}`)}</button>
                </form>
              ) : m.status === "completion_reported" ? (
                <p className="text-sm text-ink-muted">{t("fd_wait")}</p>
              ) : null}

              <details className="text-sm">
                <summary className="min-h-12 cursor-pointer py-3 text-base font-medium">{t("fd_history")}</summary>
                <ol className="space-y-1" data-testid="field-history">
                  {m.updates.map((u, i) => (
                    <li key={i}>
                      {t(`ms_${u.to_status}`)} · {u.username} · {ageText(u.at, now)}
                      {u.rescued !== null && ` · ${u.rescued}`}
                      {u.note && <span className="block text-ink-muted">{u.note}</span>}
                    </li>
                  ))}
                </ol>
              </details>
            </article>
          );
        })}
      </main>
    </div>
  );
}
