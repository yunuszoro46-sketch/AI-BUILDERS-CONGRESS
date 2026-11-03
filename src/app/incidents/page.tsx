"use client";

import Link from "next/link";
import { useState } from "react";
import { ageText } from "@/lib/incident-view";
import { uiText } from "@/lib/strings";
import { IncidentDetail, PriorityBadge } from "./IncidentDetail";
import { useIncidents } from "./useIncidents";

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit" });

export default function IncidentsPage() {
  const { incidents, asOf, stale } = useIncidents();
  const [selected, setSelected] = useState<string | null>(null);
  const current = incidents?.find((i) => i.id === selected) ?? null;
  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-3 p-3 md:flex-row">
      <section className="md:w-1/2">
        <header className="mb-2 flex items-center justify-between">
          <h1 className="text-xl font-bold">{t("incidents_title")}</h1>
          <nav className="flex gap-2 text-sm">
            <Link className="underline" href="/">{t("nav_map")}</Link>
            <Link className="underline" href="/report">{t("nav_report")}</Link>
          </nav>
        </header>
        {stale && <p role="status" className="mb-2 rounded bg-amber-100 p-2 text-sm">{t("incidents_stale", { time: asOf ? clock(asOf) : "—" })}</p>}
        {incidents && incidents.length === 0 && <p className="rounded bg-gray-100 p-3" data-testid="incidents-empty">{t("incidents_empty")}</p>}
        <ul className="space-y-2" data-testid="incident-list">
          {incidents?.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                onClick={() => setSelected(i.id)}
                data-testid="incident-card"
                aria-pressed={i.id === selected}
                className={`w-full rounded-lg border bg-white p-3 text-left shadow-sm ${i.id === selected ? "border-blue-600 ring-2 ring-blue-300" : "border-gray-300"}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <PriorityBadge a={i.assessment} />
                  <span className="font-semibold">{i.assessment?.status === "ok" ? t(`type_${i.assessment.assessment.incident_type}`) : t("not_assessed")}</span>
                  <span className="ml-auto text-xs text-gray-600">{t("received_ago", { age: ageText(i.received_at, Date.now()) })}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-gray-800">{i.note ?? t(`kind_${i.kind}`)}</p>
                <p className="mt-1 text-xs text-gray-600">{t("unverified")}</p>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <aside className="rounded-lg border border-gray-300 bg-white md:w-1/2" data-testid="detail-panel">
        {current ? <IncidentDetail incident={current} /> : <p className="p-4 text-sm text-gray-600">{t("incidents_select")}</p>}
      </aside>
    </main>
  );
}
