"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { AssessmentWire } from "@/lib/incident-view";
import { chipText, uiText } from "@/lib/strings";
import { WARD } from "@/lib/ward";
import { AssessmentPanel } from "../incidents/IncidentDetail";

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const SITUATIONS = ["unknown", "trapped", "injured", "fire", "medical", "other"] as const;
const PEOPLE = ["1", "2-5", "6+"] as const;
const CENTRE = { lat: (WARD.bbox.north + WARD.bbox.south) / 2, lon: (WARD.bbox.east + WARD.bbox.west) / 2 };

// A stable per-browser id for the "device" (not personal). Storage can be blocked, so it falls back to a fresh id.
function deviceId(): string {
  try {
    const have = localStorage.getItem("qs_device_id");
    if (have) return have;
    const id = crypto.randomUUID();
    localStorage.setItem("qs_device_id", id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

type Done = { receivedAt: string; assessment: AssessmentWire };

export default function ReportPage() {
  const [note, setNote] = useState("");
  const [situation, setSituation] = useState<(typeof SITUATIONS)[number]>("unknown");
  const [people, setPeople] = useState<(typeof PEOPLE)[number]>("1");
  const [lat, setLat] = useState(CENTRE.lat.toFixed(5));
  const [lon, setLon] = useState(CENTRE.lon.toFixed(5));
  const [fix, setFix] = useState<{ accuracy: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  // Invariant 4: the id is made once, when the report is first submitted, and reused by every retry of it.
  const pending = useRef<{ id: string; created_at: string } | null>(null);

  function locate() {
    navigator.geolocation?.getCurrentPosition(
      (p) => {
        setLat(p.coords.latitude.toFixed(5));
        setLon(p.coords.longitude.toFixed(5));
        setFix({ accuracy: p.coords.accuracy });
      },
      () => setError(t("report_location_manual")),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    pending.current ??= { id: crypto.randomUUID(), created_at: new Date().toISOString() };
    const body = {
      id: pending.current.id,
      kind: "sos",
      device_id: deviceId(),
      created_at: pending.current.created_at,
      lat: Number(lat),
      lon: Number(lon),
      accuracy_m: fix ? fix.accuracy : 0,
      location_source: fix ? "gnss" : "manual",
      situation,
      people,
      ...(note.trim() ? { note: note.trim() } : {}),
      lang: "en",
      app_version: "web-demo",
    };
    try {
      const res = await fetch("/api/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (res.status === 400) {
        const j = (await res.json()) as { reason?: string };
        setError(t("report_refused", { reason: j.reason ?? "invalid" }));
        pending.current = null; // a refused report was never saved; the next try is a new report
      } else if (!res.ok) {
        setError(t("report_failed"));
      } else {
        const j = (await res.json()) as { receipt: { received_at: string }; assessment: AssessmentWire };
        setDone({ receivedAt: j.receipt.received_at, assessment: j.assessment });
        pending.current = null;
      }
    } catch {
      setError(t("report_failed")); // network failure changes nothing; retry is the same POST
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <main className="mx-auto max-w-xl space-y-4 p-4">
        <h1 className="text-xl font-bold">{t("report_saved_title")}</h1>
        <p className="rounded bg-blue-50 p-3 text-sm" data-testid="receipt">{chipText("gateway", "en", done.receivedAt)}</p>
        <AssessmentPanel a={done.assessment} />
        <div className="flex gap-3 text-sm">
          <Link className="rounded bg-blue-700 px-4 py-2 font-semibold text-white" href="/incidents" data-testid="see-incidents">{t("see_incidents")}</Link>
          <button type="button" className="rounded border px-4 py-2" onClick={() => { setDone(null); setNote(""); }}>{t("report_another")}</button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">{t("report_title")}</h1>
        <nav className="flex gap-3 text-sm">
          <Link className="underline" href="/">{t("nav_map")}</Link>
          <Link className="underline" href="/incidents">{t("nav_incidents")}</Link>
        </nav>
      </header>
      <p className="text-sm text-gray-700">{t("report_intro")}</p>
      <form onSubmit={submit} className="space-y-4" data-testid="report-form">
        <label className="block text-sm font-semibold">
          {t("report_note")}
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} rows={3} className="mt-1 w-full rounded border p-2 font-normal" data-testid="note" />
        </label>
        <label className="block text-sm font-semibold">
          {t("report_situation")}
          <select value={situation} onChange={(e) => setSituation(e.target.value as typeof situation)} className="mt-1 w-full rounded border p-2 font-normal" data-testid="situation">
            {SITUATIONS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          {t("report_people")}
          <select value={people} onChange={(e) => setPeople(e.target.value as typeof people)} className="mt-1 w-full rounded border p-2 font-normal" data-testid="people">
            {PEOPLE.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <fieldset className="space-y-2 text-sm">
          <legend className="font-semibold">{t("report_where")}</legend>
          <div className="flex gap-2">
            <input aria-label="latitude" value={lat} onChange={(e) => { setLat(e.target.value); setFix(null); }} className="w-1/2 rounded border p-2" data-testid="lat" inputMode="decimal" />
            <input aria-label="longitude" value={lon} onChange={(e) => { setLon(e.target.value); setFix(null); }} className="w-1/2 rounded border p-2" data-testid="lon" inputMode="decimal" />
          </div>
          <button type="button" onClick={locate} className="rounded border px-3 py-1" data-testid="use-location">{t("report_use_location")}</button>
          <p className="text-gray-600">{fix ? t("report_location_gnss", { m: Math.round(fix.accuracy) }) : t("report_location_manual")}</p>
        </fieldset>
        {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-900" data-testid="report-error">{error}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-lg bg-blue-700 py-3 text-lg font-bold text-white disabled:opacity-60" data-testid="submit">
          {busy ? t("report_submitting") : t("report_submit")}
        </button>
      </form>
    </main>
  );
}
