"use client";

import { useId, useMemo } from "react";
import { dayLabel, hhmmDhaka } from "@/lib/quake-view";
import { quakeStats, type QuakeStats } from "@/lib/quake-stats";
import type { MagnitudeBand, QuakeFeedWire } from "@/lib/quakes";
import { uiText } from "@/lib/strings";

// W3: counts for the 14 days of the copy on screen, by Dhaka day and by magnitude band. Plain SVG, no chart library.
// Every bar has its number printed beside it and every chart has a text summary and a table, so nothing depends on
// colour or on seeing the chart. The window ends when the copy was fetched (quake-stats.ts), and a stale copy keeps
// the stale banner above it (QuakesView). Counts only: no forecast, no risk wording.

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;

export default function QuakeStatsView({ feed }: { feed: QuakeFeedWire }) {
  const stats = useMemo(() => quakeStats(feed.quakes, feed.fetched_at), [feed]);
  if (!stats) return null;
  const from = dayLabel(stats.from) ?? stats.from;
  const to = dayLabel(stats.to) ?? stats.to;
  const summary = stats.total === 0 ? t("st_empty", { time: hhmmDhaka(feed.fetched_at) ?? "?" }) : t("st_summary", { total: stats.total.toLocaleString("en-GB"), from, to });

  return (
    <section aria-labelledby="st-title" className="mx-auto w-full max-w-5xl px-4 py-5" data-testid="qk-stats">
      <h2 id="st-title" className="text-lg font-semibold">
        {t("st_title")}
      </h2>
      <p className="mt-1 text-sm text-ink" data-testid="st-summary">
        {summary}
      </p>
      <p className="mt-1 text-xs text-ink-muted">
        {t("st_note")} {t("st_partial", { day: to, time: hhmmDhaka(feed.fetched_at) ?? "?" })}
      </p>

      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <DayChart stats={stats} empty={summary} />
        <BandChart stats={stats} />
      </div>
    </section>
  );
}

function DayChart({ stats, empty }: { stats: QuakeStats; empty: string }) {
  const peak = stats.byDay.reduce((a, b) => (b.count > a.count ? b : a), stats.byDay[0]);
  const desc = stats.total === 0 ? empty : t("st_peak", { count: peak.count, day: dayLabel(peak.day) ?? peak.day });
  const rows = stats.byDay.map((d) => ({ key: d.day, label: dayLabel(d.day) ?? d.day, count: d.count, fill: "var(--qs-mag-3)" }));
  return <BarRows title={t("st_by_day")} desc={desc} head={t("st_day")} rows={rows} labelPct={20} testid="st-by-day" />;
}

function BandChart({ stats }: { stats: QuakeStats }) {
  const desc = stats.byBand.map((b) => `${b.label}: ${b.count}`).join(", ");
  const rows = stats.byBand.map((b) => ({ key: String(b.band), label: b.label, count: b.count, fill: `var(--qs-mag-${b.band as MagnitudeBand})` }));
  return <BarRows title={t("st_by_band")} desc={desc} head={t("st_band")} rows={rows} labelPct={28} testid="st-by-band" srOnlyDesc />;
}

type Row = { key: string; label: string; count: number; fill: string };

// Horizontal bars in an SVG with no viewBox, so text stays at its real size on a phone. Positions are percentages of
// the width; the label column is `labelPct` wide and the count is printed right after each bar.
function BarRows({ title, desc, head, rows, labelPct, testid, srOnlyDesc }: { title: string; desc: string; head: string; rows: Row[]; labelPct: number; testid: string; srOnlyDesc?: boolean }) {
  const titleId = useId();
  const descId = useId();
  const max = Math.max(1, ...rows.map((r) => r.count));
  const rowH = 28;
  const barSpan = 100 - labelPct - 12; // leaves room for the count after the longest bar
  return (
    <figure className="rounded-lg border border-line bg-surface p-4" data-testid={testid}>
      <figcaption id={titleId} className="font-medium">
        {title}
      </figcaption>
      <p id={descId} className={srOnlyDesc ? "sr-only" : "mt-0.5 text-sm text-ink-muted"}>
        {desc}
      </p>
      <svg width="100%" height={rows.length * rowH} role="img" aria-labelledby={`${titleId} ${descId}`} className="mt-3 block text-ink">
        {rows.map((r, i) => {
          const y = i * rowH;
          const w = (r.count / max) * barSpan;
          return (
            <g key={r.key}>
              <text x="0" y={y + rowH / 2 + 5} fontSize={13} fill="currentColor">
                {r.label}
              </text>
              <rect x={`${labelPct}%`} y={y + 5} width={`${r.count > 0 ? Math.max(w, 0.6) : 0}%`} height={rowH - 10} rx={2} fill={r.fill} />
              <text x={`${labelPct + w + 1.5}%`} y={y + rowH / 2 + 5} fontSize={13} fill="currentColor" className="tabular">
                {r.count}
              </text>
            </g>
          );
        })}
      </svg>
      <details className="mt-3 text-sm">
        <summary className="min-h-11 cursor-pointer py-2 text-focus underline">{t("st_table")}</summary>
        <table className="mt-2 w-full text-left">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="py-1 font-medium">{head}</th>
              <th scope="col" className="py-1 text-right font-medium">{t("st_count")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-line">
                <td className="py-1">{r.label}</td>
                <td className="tabular py-1 text-right">{r.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
