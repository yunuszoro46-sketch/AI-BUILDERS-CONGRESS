"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { applyFilters, NO_FILTERS, type Bounds, type Filters } from "@/lib/incident-filter";
import { ageText, type IncidentWire } from "@/lib/incident-view";
import { uiText } from "@/lib/strings";
import { FilterPanel } from "./FilterPanel";
import { IncidentDetail, PriorityBadge } from "./IncidentDetail";
import { useIncidents } from "./useIncidents";

// MapLibre needs `window`, so the map loads on the client only.
const MapView = dynamic(() => import("../map/MapView"), { ssr: false, loading: () => <div className="h-full w-full bg-canvas" /> });

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit" });

function Legend() {
  const items: [string, string][] = [["U", "priority_urgent"], ["H", "priority_high"], ["M", "priority_medium"], ["L", "priority_low"], ["?", "priority_unknown"]];
  const color = (l: string) => `var(--qs-p-${{ U: "urgent", H: "high", M: "medium", L: "low", "?": "unknown" }[l]})`;
  return (
    <details className="max-w-[17rem] rounded-md bg-surface text-sm text-ink shadow-panel" data-testid="legend">
      <summary className="cursor-pointer px-3 py-2 font-semibold">{t("legend_title")}</summary>
      <div className="space-y-1.5 px-3 pb-3">
        <ul className="space-y-1">
          {items.map(([l, key]) => (
            <li key={l} className="flex items-center gap-2">
              <span aria-hidden="true" className="inline-flex h-5 w-5 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-p-ink" style={{ background: color(l) }}>{l}</span>
              {t(key)}
            </li>
          ))}
        </ul>
        <p className="text-xs text-ink-muted">{t("legend_note")}</p>
        <p className="text-xs">{t("legend_cluster")}</p>
        <p className="text-xs">{t("legend_hazard_reported")}</p>
        <p className="text-xs">{t("legend_hazard_confirmed")}</p>
      </div>
    </details>
  );
}

export default function Workspace() {
  const { incidents, asOf, stale } = useIncidents();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  // A report can be opened by link: /incidents#<report id>.
  useEffect(() => {
    const read = () => setSelected(window.location.hash.slice(1) || null);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const select = useCallback((id: string | null) => {
    // Going back to the queue puts focus on the row that was open.
    if (id === null) { const prev = window.location.hash.slice(1); requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-row-id="${prev}"]`)?.focus()); }
    setSelected(id);
    history.replaceState(null, "", id ? `#${id}` : window.location.pathname);
  }, []);

  // "Only reports in the map view" uses the live map box; the map itself always shows every filtered report.
  const effective = useMemo<Filters>(() => (filters.inView ? { ...filters, inView: bounds } : filters), [filters, bounds]);
  const list = useMemo(() => incidents ?? [], [incidents]);
  const shown = useMemo(() => applyFilters(list, effective), [list, effective]);
  const forMap = useMemo(() => applyFilters(list, { ...effective, inView: null }), [list, effective]);
  const current = selected ? list.find((i) => i.id === selected) ?? null : null;
  const unreviewed = list.filter((i) => i.state === "received").length;
  const urgent = list.filter((i) => i.assessment?.status === "ok" && i.assessment.assessment.priority === "urgent").length;
  const failed = incidents === null && stale;

  return (
    <div className="flex h-dvh flex-col bg-canvas text-ink">
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-surface px-4 py-2">
        <h1 className="text-lg font-bold">{t("ws_title")}</h1>
        <p className="tabular order-last w-full text-sm text-ink-muted sm:order-none sm:w-auto" data-testid="summary">
          {list.length} reports · {unreviewed} waiting for a verifier · {urgent} AI-urgent{asOf && <> · updated {clock(asOf)}</>}
        </p>
        <nav className="ml-auto flex gap-2 text-sm" aria-label="Main">
          <Link href="/report" className="rounded-md bg-action px-3 py-1.5 font-semibold text-action-ink" data-testid="nav-report">{t("nav_report")}</Link>
        </nav>
      </header>
      <p className="shrink-0 border-b border-line bg-warn-bg px-4 py-1 text-xs text-warn-ink">{t("ws_unverified_banner")}</p>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section className="relative min-h-[34dvh] flex-1" aria-label="Map">
          <MapView mode="workspace" incidents={forMap} selectedId={selected} onSelect={select} onBounds={setBounds} showHazards stale={stale && incidents !== null} loading={incidents === null && !stale} />
          <div className="absolute left-3 top-3 z-10"><Legend /></div>
        </section>

        <aside className="flex max-h-[52dvh] shrink-0 flex-col overflow-y-auto border-t border-line bg-surface lg:max-h-none lg:w-[400px] lg:border-l lg:border-t-0" aria-label="Review queue and incident detail" data-testid="detail-panel">
          {current ? (
            <IncidentDetail incident={current} all={list} onSelect={select} onBack={() => select(null)} />
          ) : (
            <>
              <FilterPanel filters={filters} onChange={setFilters} canUseView={bounds !== null} />
              <div className="px-4 py-3">
                <h2 className="text-base font-bold">{t("queue_title")}</h2>
                <p className="text-xs text-ink-muted" data-testid="queue-count">{t("queue_count", { shown: shown.length, total: list.length })}</p>
                <p className="text-xs text-ink-muted">{t("queue_hint")}</p>
              </div>
              {failed && <p role="alert" className="mx-4 rounded-md bg-danger-bg p-3 text-sm text-danger-ink" data-testid="feed-error">{t("feed_error")}</p>}
              {incidents === null && !failed && <p role="status" className="px-4 text-sm text-ink-muted">{t("feed_loading")}</p>}
              {incidents && list.length === 0 && <p className="mx-4 rounded-md bg-raised p-3 text-sm" data-testid="incidents-empty">{t("incidents_empty")}</p>}
              {incidents && list.length > 0 && shown.length === 0 && <p className="mx-4 rounded-md bg-raised p-3 text-sm" data-testid="filtered-empty">{t("queue_filtered_empty")}</p>}
              {stale && incidents !== null && <p role="status" className="mx-4 mb-2 rounded-md bg-warn-bg p-2 text-sm text-warn-ink">{t("incidents_stale", { time: asOf ? clock(asOf) : "—" })}</p>}
              <ul className="space-y-2 px-4 pb-4" data-testid="incident-list">
                {shown.map((i) => <QueueRow key={i.id} i={i} onSelect={select} />)}
              </ul>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function QueueRow({ i, onSelect }: { i: IncidentWire; onSelect: (id: string) => void }) {
  const ok = i.assessment?.status === "ok" ? i.assessment.assessment : null;
  return (
    <li>
      <button type="button" onClick={() => onSelect(i.id)} data-testid="incident-card" data-row-id={i.id} className="w-full rounded-md border border-line-strong bg-raised p-3 text-left hover:bg-canvas">
        <span className="flex flex-wrap items-center gap-2">
          <PriorityBadge a={i.assessment} />
          <span className="text-sm font-semibold">{ok ? t(`type_${ok.incident_type}`) : t("not_assessed")}</span>
          <span className="tabular ml-auto text-xs text-ink-muted">{ageText(i.received_at, Date.now())}</span>
        </span>
        <span className="mt-1 line-clamp-2 block text-sm">{i.note ?? t(`kind_${i.kind}`)}</span>
        <span className="mt-1 block text-xs text-ink-muted">{t("unverified")} · {i.state === "received" ? t("state_received") : i.state}</span>
      </button>
    </li>
  );
}
