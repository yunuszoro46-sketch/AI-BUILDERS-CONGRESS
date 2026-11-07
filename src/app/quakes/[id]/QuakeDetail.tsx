"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { ageText } from "@/lib/incident-view";
import { findQuake } from "@/lib/quake-stats";
import { dhakaDateTime, hhmmDhaka, magToken, utcDateTime } from "@/lib/quake-view";
import { distanceKm, type Quake } from "@/lib/quakes";
import { APP_NAME, uiText } from "@/lib/strings";
import { useLocate, useNow } from "../useLocate";
import { useQuakes } from "../useQuakes";

// W3: one earthquake from the copy on this device (the same copy as /quakes, read by useQuakes). It always says where
// the data came from and when that copy was fetched, and a stale copy says so. An id that is not in the copy is "not in
// this copy", never "did not happen". Distance only after the person chooses to share their location.

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const QuakeMap = dynamic(() => import("../QuakeMap"), {
  ssr: false,
  loading: () => (
    <p role="status" className="p-4 text-sm text-ink-muted">
      {t("map_loading")}
    </p>
  ),
});

export default function QuakeDetail() {
  const params = useParams<{ id: string }>();
  const id = typeof params?.id === "string" ? decodeURIComponent(params.id) : "";
  const { feed, stale, loading } = useQuakes();
  const now = useNow();
  const q = findQuake(feed, id);
  const updated = feed ? hhmmDhaka(feed.fetched_at) : null;

  useEffect(() => {
    if (q) document.title = `${t("qd_heading", { mag: q.mag.toFixed(1) })} · ${APP_NAME}`;
  }, [q]);

  return (
    <main className="min-h-dvh bg-canvas text-ink">
      <div className="mx-auto w-full max-w-3xl px-4 pb-10 pt-4">
        <Link href="/quakes" className="inline-flex min-h-11 items-center gap-1 text-sm text-focus underline" data-testid="qd-back">
          <span aria-hidden="true">←</span> {t("qd_back")}
        </Link>

        {feed && stale && (
          <p role="status" data-testid="qk-stale" className="mt-2 rounded-md bg-warn-bg px-3 py-2 text-sm text-warn-ink">
            {t("qk_stale", { time: updated ?? "?", age: ageText(feed.fetched_at, now) })}
          </p>
        )}

        {!feed && (
          <p role="status" data-testid={loading ? "qk-loading" : "qk-none-yet"} className="mt-4">
            {loading ? t("qk_loading") : t("qk_none_yet")}
          </p>
        )}

        {feed && !q && !loading && (
          <section className="mt-4" data-testid="qd-not-found">
            <h1 className="text-xl font-semibold">{t("qd_not_found_title")}</h1>
            <p className="mt-2">{t("qd_not_found", { time: updated ?? "?" })}</p>
          </section>
        )}
        {feed && !q && loading && (
          <p role="status" data-testid="qk-loading" className="mt-4">
            {t("qk_loading")}
          </p>
        )}

        {feed && q && <Detail q={q} feedSource={feed.source} fetchedAt={feed.fetched_at} now={now} />}
      </div>
    </main>
  );
}

function Detail({ q, feedSource, fetchedAt, now }: { q: Quake; feedSource: string; fetchedAt: string; now: number }) {
  const { where, locate } = useLocate();
  const dhaka = dhakaDateTime(q.time);
  const utc = utcDateTime(q.time);
  const depth = Math.round(q.depth_km * 10) / 10;

  return (
    <article className="mt-3" data-testid="qd-detail">
      <header className="flex items-start gap-4">
        <span
          role="img"
          aria-label={t("qk_mag_label", { mag: q.mag.toFixed(1) })}
          className="tabular grid h-20 w-24 shrink-0 place-items-center rounded-lg text-4xl font-bold"
          style={{ background: `var(${magToken(q.mag)})`, color: "var(--qs-p-ink)" }}
          data-testid="qd-mag"
        >
          {q.mag.toFixed(1)}
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold leading-snug">
            {t("qd_heading", { mag: q.mag.toFixed(1) })}
          </h1>
          <p className="mt-1 break-words text-lg" data-testid="qd-place">
            {q.place ?? t("qd_unknown")}
          </p>
          <p className="mt-1 text-sm text-ink-muted">{ageText(q.time, now)}</p>
        </div>
      </header>

      <dl className="mt-5 grid gap-x-6 rounded-lg border border-line bg-surface sm:grid-cols-[max-content_1fr]">
        <Row label={t("qd_time")} testid="qd-time">
          {dhaka && utc ? t("qd_time_value", { dhaka, utc }) : t("qd_unknown")}
        </Row>
        <Row label={t("qd_depth")} testid="qd-depth">
          {t("qd_depth_value", { km: depth })}
        </Row>
        <Row label={t("qd_coords")} testid="qd-coords">
          <span className="tabular">
            {q.lat.toFixed(3)}, {q.lon.toFixed(3)}
          </span>
        </Row>
        <Row label={t("qd_distance")} testid="qd-distance">
          {where.status === "fix" ? (
            t("qk_distance", { km: Math.round(distanceKm(where.me, q)).toLocaleString("en-GB") })
          ) : (
            <span className="flex flex-col items-start gap-2">
              <span className="text-ink-muted">{where.status === "denied" ? t("qk_location_denied") : t("qd_distance_none")}</span>
              {where.status !== "denied" && (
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
            </span>
          )}
        </Row>
        <Row label={t("qd_source")} testid="qd-source" last>
          <span className="flex flex-col gap-1">
            <span>{t("qd_source_value", { source: feedSource, time: hhmmDhaka(fetchedAt) ?? "?", age: ageText(fetchedAt, now) })}</span>
            {q.url ? (
              <a href={q.url} target="_blank" rel="noopener noreferrer" className="text-focus underline" data-testid="qd-source-link">
                {t("qd_source_link")}
              </a>
            ) : (
              <span className="text-ink-muted">{t("qd_source_link_none")}</span>
            )}
          </span>
        </Row>
      </dl>

      <div className="relative mt-5 h-72 overflow-hidden rounded-lg border border-line" data-testid="qd-map-wrap">
        <QuakeMap quakes={[q]} focus={{ lat: q.lat, lon: q.lon }} label={t("qd_map_label")} />
      </div>
    </article>
  );
}

function Row({ label, testid, last, children }: { label: string; testid: string; last?: boolean; children: React.ReactNode }) {
  const line = last ? "" : "border-b border-line";
  return (
    <>
      <dt className={`px-4 pt-3 text-sm text-ink-muted sm:pb-3 ${line} max-sm:border-b-0`}>{label}</dt>
      <dd className={`px-4 pb-3 pt-1 sm:pt-3 ${line}`} data-testid={testid}>
        {children}
      </dd>
    </>
  );
}
