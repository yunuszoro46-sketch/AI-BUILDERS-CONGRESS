"use client";

import { useEffect, useState } from "react";
import { INCIDENT_TYPES, PRIORITIES, type IncidentType, type Priority } from "@/lib/assessment";
import { activeFilterCount, NO_FILTERS, type Filters, type StatusFilter } from "@/lib/incident-filter";
import { priorityColor, priorityLetter } from "@/lib/incident-view";
import { uiText } from "@/lib/strings";

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const field = "mt-1 w-full rounded-md border border-line-strong bg-raised px-2 py-1.5 text-sm text-ink";

export function FilterPanel({ filters, onChange, canUseView }: { filters: Filters; onChange: (f: Filters) => void; canUseView: boolean }) {
  const n = activeFilterCount(filters);
  // Open by default on wide screens, where the queue has room; collapsed on narrow ones so the queue stays visible.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(window.matchMedia("(min-width: 1024px)").matches), []);
  const togglePriority = (p: Priority) => onChange({ ...filters, priorities: filters.priorities.includes(p) ? filters.priorities.filter((x) => x !== p) : [...filters.priorities, p] });
  return (
    <details className="border-b border-line" open={open} onToggle={(e) => setOpen(e.currentTarget.open)} data-testid="filters">
      <summary className="flex cursor-pointer items-center justify-between px-4 py-2 text-sm font-semibold text-ink">
        <span>{t("filters_title")}</span>
        {n > 0 && <span className="rounded-sm bg-action px-2 py-0.5 text-xs text-action-ink">{t("filters_active", { n })}</span>}
      </summary>
      <div className="space-y-3 px-4 pb-3">
        <fieldset>
          <legend className="text-xs font-semibold text-ink-muted">{t("filter_priority")}</legend>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {[...PRIORITIES].map((p) => {
              const on = filters.priorities.includes(p);
              return (
                <label key={p} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${on ? "border-ink bg-raised text-ink" : "border-line-strong text-ink-muted"}`}>
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => togglePriority(p)} data-testid={`filter-priority-${p}`} />
                  <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full" style={{ background: priorityColor(p) }} />
                  <span aria-hidden="true" className="tabular">{priorityLetter(p)}</span>
                  {t(`priority_${p}`)}
                  {on && <span className="sr-only"> (selected)</span>}
                </label>
              );
            })}
          </div>
        </fieldset>
        <label className="block text-xs font-semibold text-ink-muted">
          {t("filter_type")}
          <select className={field} value={filters.types[0] ?? ""} onChange={(e) => onChange({ ...filters, types: e.target.value ? [e.target.value as IncidentType] : [] })} data-testid="filter-type">
            <option value="">{t("filter_any_type")}</option>
            {INCIDENT_TYPES.map((x) => <option key={x} value={x}>{t(`type_${x}`)}</option>)}
          </select>
        </label>
        <label className="block text-xs font-semibold text-ink-muted">
          {t("filter_status")}
          <select className={field} value={filters.status} onChange={(e) => onChange({ ...filters, status: e.target.value as StatusFilter })} data-testid="filter-status">
            {(["all", "unreviewed", "reviewed", "ai_unavailable"] as const).map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
          </select>
        </label>
        <label className="block text-xs font-semibold text-ink-muted">
          {t("filter_confidence")}
          <select className={field} value={filters.minConfidence} onChange={(e) => onChange({ ...filters, minConfidence: Number(e.target.value) })} data-testid="filter-confidence">
            <option value={0}>{t("conf_any")}</option>
            {[0.6, 0.8].map((c) => <option key={c} value={c}>{t("conf_min", { pct: Math.round(c * 100) })}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={filters.inView !== null} disabled={!canUseView} onChange={(e) => onChange({ ...filters, inView: e.target.checked ? ({ west: 0, south: 0, east: 0, north: 0 }) : null })} data-testid="filter-view" />
          {t("view_only")}
        </label>
        {n > 0 && (
          <button type="button" className="rounded-md border border-line-strong px-3 py-1.5 text-sm text-ink hover:bg-raised" onClick={() => onChange(NO_FILTERS)} data-testid="filters-clear">
            {t("filters_clear")}
          </button>
        )}
      </div>
    </details>
  );
}
