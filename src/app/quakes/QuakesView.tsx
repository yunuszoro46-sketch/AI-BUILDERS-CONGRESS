"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { ageText } from "@/lib/incident-view";
import { MAG_FILTERS, hhmmDhaka, magToken } from "@/lib/quake-view";
import { distanceKm, filterByMinMag, type Quake } from "@/lib/quakes";
import { uiText } from "@/lib/strings";
import { useQuakes } from "./useQuakes";

// The public earthquake page: the latest earthquakes from USGS as a list or a map, with a minimum-magnitude filter.
// It always says where the data came from and when it was fetched. With no connection it shows the copy kept on this
// device and its age; with no copy at all it says so. It never says there are no earthquakes because a fetch failed
// (invariant 10). Plain words only: "latest", "updated"; never "live" or "real-time" (invariant 7).

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const QuakeMap = dynamic(() => import("./QuakeMap"), {
  ssr: false,
  loading: () => (
    <p role="status" className="p-4 text-sm text-ink-muted">
      {t("map_loading")}
    </p>
  ),
});

type Me = { lat: number; lon: number };
type Where = { status: "idle" } | { status: "locating" } | { status: "denied" } | { status: "fix"; me: Me };

function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

const pill = (active: boolean) =>
  `min-h-11 rounded-full px-4 text-sm font-medium ${active ? "bg-action text-action-ink" : "text-ink hover:bg-raised"}`;
const chip = (active: boolean) =>
  `min-h-11 min-w-11 rounded-full border px-3.5 text-sm font-medium ${
    active ? "border-action bg-action text-action-ink" : "border-line-strong bg-surface text-ink hover:bg-raised"
  }`;

export default function QuakesView() {
  const { feed, stale, loading } = useQuakes();
  const now = useNow();
  const [view, setView] = useState<"list" | "map">("list");
  const [minMag, setMinMag] = useState<number | null>(null);
  const [where, setWhere] = useState<Where>({ status: "idle" });

  const shown = useMemo(() => (feed ? filterByMinMag(feed.quakes, minMag) : []), [feed, minMag]);
  const me = where.status === "fix" ? where.me : null;

  // Asked only after a tap. The list never waits on it.
  const locate = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setWhere({ status: "denied" });
      return;
    }
    setWhere({ status: "locating" });
    navigator.geolocation.getCurrentPosition(
      (pos) => setWhere({ status: "fix", me: { lat: pos.coords.latitude, lon: pos.coords.longitude } }),
      () => setWhere({ status: "denied" }),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 },
    );
  };

  const updated = feed ? hhmmDhaka(feed.fetched_at) : null;

  return (
    <main className="flex min-h-dvh flex-col bg-canvas text-ink">
      <header className="border-b border-line bg-surface px-4 pb-3 pt-4">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-semibold">{t("qk_title")}</h1>
            <div role="group" aria-label={t("nav_quakes")} className="inline-flex gap-1 rounded-full border border-line-strong bg-raised p-0.5">
              <button type="button" aria-pressed={view === "list"} className={pill(view === "list")} onClick={() => setView("list")} data-testid="view-list">
                {t("qk_list")}
              </button>
              <button type="button" aria-pressed={view === "map"} className={pill(view === "map")} onClick={() => setView("map")} data-testid="view-map">
                {t("qk_map")}
              </button>
            </div>
          </div>
          {feed && (
            <p className="text-sm text-ink-muted" data-testid="qk-source">
              {t("qk_source", { source: feed.source, time: updated ?? "?" })}
            </p>
          )}
          <div role="group" aria-label={t("qk_filter")} className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink-muted">{t("qk_filter")}</span>
            {MAG_FILTERS.map((m) => (
              <button key={String(m)} type="button" aria-pressed={minMag === m} className={chip(minMag === m)} onClick={() => setMinMag(m)} data-testid={`filter-${m ?? "all"}`}>
                {m === null ? t("qk_filter_all") : `${m}+`}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-xs text-ink-muted">{t("qk_scope")}</p>
            {view === "list" && where.status !== "fix" && (
              <button
                type="button"
                onClick={locate}
                disabled={where.status === "locating"}
                className="min-h-11 rounded-md border border-line-strong bg-surface px-3 text-sm text-ink hover:bg-raised disabled:opacity-60"
                data-testid="use-location"
              >
                {where.status === "locating" ? t("locating") : t("qk_use_location")}
              </button>
            )}
          </div>
          {where.status === "denied" && view === "list" && (
            <p role="status" className="text-sm text-ink-muted">
              {t("qk_location_denied")}
            </p>
          )}
        </div>
      </header>

      {feed && stale && (
        <p role="status" data-testid="qk-stale" className="bg-warn-bg px-4 py-2 text-sm text-warn-ink">
          {t("qk_stale", { time: updated ?? "?", age: ageText(feed.fetched_at, now) })}
        </p>
      )}

      {!feed && (
        <p role="status" data-testid={loading ? "qk-loading" : "qk-none-yet"} className="mx-auto w-full max-w-5xl p-4 text-ink">
          {loading ? t("qk_loading") : t("qk_none_yet")}
        </p>
      )}

      {feed && shown.length === 0 && (
        <p role="status" data-testid="qk-none-match" className="mx-auto w-full max-w-5xl p-4 text-ink">
          {t("qk_none_match", { mag: minMag ?? 0 })}
        </p>
      )}

      {view === "list" && shown.length > 0 && (
        <ul className="mx-auto w-full max-w-5xl bg-surface" data-testid="qk-list">
          {shown.map((q) => (
            <QuakeRow key={q.id} q={q} now={now} me={me} />
          ))}
        </ul>
      )}

      {view === "map" && (
        <div className="relative min-h-[420px] flex-1" data-testid="qk-map-wrap">
          <QuakeMap quakes={shown} />
        </div>
      )}
    </main>
  );
}

function QuakeRow({ q, now, me }: { q: Quake; now: number; me: Me | null }) {
  const depth = t("qk_depth", { km: Math.round(q.depth_km * 10) / 10 });
  const parts = [ageText(q.time, now), depth];
  if (me) parts.push(t("qk_distance", { km: Math.round(distanceKm(me, q)).toLocaleString("en-GB") }));
  return (
    <li className="flex gap-3 border-b border-line px-4 py-3" data-testid="qk-row">
      <span
        role="img"
        aria-label={t("qk_mag_label", { mag: q.mag.toFixed(1) })}
        className="tabular grid h-12 w-14 shrink-0 place-items-center rounded-md text-xl font-bold"
        style={{ background: `var(${magToken(q.mag)})`, color: "var(--qs-p-ink)" }}
      >
        {q.mag.toFixed(1)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium">{q.place ?? t("qk_place_unknown")}</p>
        <p className="text-sm text-ink-muted">{parts.filter(Boolean).join(" · ")}</p>
        {q.url && (
          <a href={q.url} target="_blank" rel="noopener noreferrer" className="text-sm text-focus underline">
            {t("qk_open_source")}
          </a>
        )}
      </div>
    </li>
  );
}
