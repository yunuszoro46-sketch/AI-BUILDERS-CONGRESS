"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { hhmmDhaka } from "@/lib/quake-view";
import { aiView, boundsCentre, detectLang, type AiView, type Bounds } from "@/lib/report-view";
import { uiText } from "@/lib/strings";

const MapView = dynamic(() => import("../map/MapView"), { ssr: false, loading: () => <div className="h-full w-full bg-canvas" /> });

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const CATEGORIES = ["unknown", "trapped", "injured", "fire", "medical", "other"] as const;
const PEOPLE = ["1", "2-5", "6+"] as const;
const input = "mt-1 w-full rounded-md border border-line-strong bg-raised px-3 py-2 text-base text-ink";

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

type Done = { id: string; receivedAt: string };
type AiWire = { status: "pending" | "ok" | "unavailable"; assessment?: { incident_type: string } };
// AI-3b: after the save, the assessment runs on the server. This asks GET /api/incidents/:id every 1.5 s for up to
// 45 s and only reports progress. The public never sees the AI's classification here; responders do.
function useAssessmentProgress(id: string | null, first: AiView): AiView {
  const [view, setView] = useState<AiView>(first);
  useEffect(() => {
    setView(first);
    if (!id || first !== "pending") return;
    let live = true;
    let failures = 0;
    const started = Date.now();
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/incidents/${id}`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as { incident: { assessment_status: string; assessment: { assessment: { incident_type: string } } | null } };
        failures = 0;
        const next = aiView(j.incident.assessment_status, j.incident.assessment?.assessment.incident_type);
        if (!live) return;
        if (next !== "pending") {
          setView(next);
          clearInterval(timer);
        } else if (Date.now() - started > 45_000) {
          setView("slow");
          clearInterval(timer);
        }
      } catch {
        if (live && ++failures >= 3) {
          setView("check_failed");
          clearInterval(timer);
        }
      }
    }, 1500);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id, first]);
  return view;
}
type Where = { lat: number; lon: number; gnss: boolean; accuracy: number | null };

export default function ReportPage() {
  const [note, setNote] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("unknown");
  const [people, setPeople] = useState<(typeof PEOPLE)[number]>("1");
  const [where, setWhere] = useState<Where | null>(null);
  const [phase, setPhase] = useState<"idle" | "saving">("idle");
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [errors, setErrors] = useState<{ where?: string; what?: string; submit?: string; locate?: string }>({});
  const [done, setDone] = useState<Done | null>(null);
  const [firstAi, setFirstAi] = useState<AiView>("pending");
  const ai = useAssessmentProgress(done?.id ?? null, firstAi);
  // Invariant 4: the id is made once, when the report is first submitted, and reused by every retry of it.
  const pending = useRef<{ id: string; created_at: string } | null>(null);
  const busy = phase !== "idle";

  function locate() {
    setErrors((e) => ({ ...e, locate: undefined }));
    if (!navigator.geolocation) return setErrors((e) => ({ ...e, locate: "This browser cannot give a location. Tap the map instead." }));
    navigator.geolocation.getCurrentPosition(
      (p) => setWhere({ lat: p.coords.latitude, lon: p.coords.longitude, gnss: true, accuracy: p.coords.accuracy }),
      () => setErrors((e) => ({ ...e, locate: "Location was not available. Tap the map instead." })),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: typeof errors = {};
    if (!where) next.where = t("rp_where_missing");
    if (!note.trim() && category === "unknown") next.what = t("rp_what_required");
    setErrors(next);
    if (next.where || next.what || !where) {
      // Move focus to the first thing to fix, so a keyboard or screen-reader user lands on it.
      requestAnimationFrame(() => document.getElementById(next.what && !next.where ? "note" : "use-location")?.focus());
      return;
    }
    setPhase("saving");
    pending.current ??= { id: crypto.randomUUID(), created_at: new Date().toISOString() };
    const body = {
      id: pending.current.id,
      kind: "sos", // the stored contract's name for a citizen incident report; this screen does not call it SOS
      device_id: deviceId(),
      created_at: pending.current.created_at,
      lat: where.lat,
      lon: where.lon,
      accuracy_m: where.gnss && where.accuracy !== null ? where.accuracy : 0,
      location_source: where.gnss ? "gnss" : "manual",
      situation: category,
      people,
      ...(note.trim() ? { note: note.trim() } : {}),
      lang: detectLang(note), // Bangla, English or mixed: read from the text, never asked
      app_version: "web-demo",
    };
    try {
      const res = await fetch("/api/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (res.status === 400) {
        const j = (await res.json()) as { reason?: string };
        setErrors({ submit: t("rp_refused", { reason: j.reason ?? "invalid" }) });
        pending.current = null; // a refused report was never saved; the next try is a new report
      } else if (!res.ok) {
        setErrors({ submit: t("rp_failed") });
      } else {
        const j = (await res.json()) as { receipt: { id: string; received_at: string }; assessment?: AiWire };
        setFirstAi(aiView(j.assessment?.status, j.assessment?.assessment?.incident_type));
        setDone({ id: j.receipt.id, receivedAt: j.receipt.received_at });
        pending.current = null;
      }
    } catch {
      setErrors({ submit: t("rp_failed") }); // a network failure changes nothing; retry is the same POST
    } finally {
      setPhase("idle");
    }
  }

  const header = (
    <header className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
      <h1 className="text-lg font-bold">{t("report_title")}</h1>
      <Link href="/incidents" className="rounded-md border border-line-strong px-3 py-1.5 text-sm hover:bg-raised">{t("nav_incidents")}</Link>
    </header>
  );

  if (done) {
    return (
      <div className="min-h-dvh bg-canvas text-ink">
        {header}
        <main className="mx-auto max-w-2xl space-y-4 p-4">
          <h2 className="text-xl font-bold">{t("rp_done_title")}</h2>
          <p className="rounded-md bg-raised p-3 text-sm" data-testid="receipt">{t("rp_saved_at", { time: hhmmDhaka(done.receivedAt) ?? "?" })}</p>
          <p className="text-sm">{t("report_id_label")}: <strong className="tabular break-all" data-testid="done-id">{done.id}</strong></p>
          <div role="status" aria-live="polite" data-testid="ai-progress" data-state={ai} className={`rounded-md p-3 text-sm ${ai === "unavailable" || ai === "check_failed" ? "bg-warn-bg text-warn-ink" : "bg-raised"}`}>
            <p className="flex items-center gap-2 font-medium">
              {ai === "pending" && <span aria-hidden="true" className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />}
              {t(`rp_ai_${ai}`)}
            </p>
            <p className="mt-1">{t("rp_ai_advisory")}</p>
          </div>
          <p className="text-sm text-ink-muted">{t("rp_done_next")}</p>
          <div className="flex flex-wrap gap-3 text-sm">
            <Link className="rounded-md bg-action px-4 py-2 font-semibold text-action-ink" href={`/incidents#${done.id}`} data-testid="see-incidents">{t("rp_open_incident")}</Link>
            <button type="button" className="rounded-md border border-line-strong px-4 py-2" onClick={() => { setDone(null); setNote(""); setCategory("unknown"); setWhere(null); }}>{t("report_another")}</button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      {header}
      <main className="mx-auto max-w-2xl space-y-4 p-4">
        <p className="rounded-md bg-warn-bg p-3 text-sm text-warn-ink" data-testid="not-dispatch">{t("rp_not_dispatch")}</p>
        <p className="text-sm text-ink-muted">{t("rp_privacy")}</p>
        <form onSubmit={submit} className="space-y-5" noValidate data-testid="report-form">
          <fieldset className="space-y-2">
            <legend className="text-base font-semibold">{t("report_where")}</legend>
            <p id="where-hint" className="text-sm text-ink-muted">{t("rp_where_hint")}</p>
            <div className="h-64 overflow-hidden rounded-md border border-line-strong" data-testid="picker">
              <MapView mode="picker" pin={where} onBounds={setBounds} onPick={(lat, lon) => { setWhere({ lat, lon, gnss: false, accuracy: null }); setErrors((x) => ({ ...x, where: undefined })); }} me={where?.gnss ? { lat: where.lat, lon: where.lon, accuracy_m: where.accuracy } : null} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={locate} className="min-h-11 rounded-md border border-line-strong px-3 py-2 text-sm hover:bg-raised" id="use-location" data-testid="use-location">{t("report_use_location")}</button>
              <button
                type="button"
                disabled={!bounds}
                onClick={() => {
                  const c = boundsCentre(bounds);
                  if (!c) return;
                  setWhere({ lat: c.lat, lon: c.lon, gnss: false, accuracy: null });
                  setErrors((x) => ({ ...x, where: undefined }));
                }}
                className="min-h-11 rounded-md border border-line-strong px-3 py-2 text-sm hover:bg-raised disabled:opacity-60"
                data-testid="pin-centre"
              >
                {t("rp_pin_centre")}
              </button>
            </div>
            <p className="text-sm text-ink-muted" data-testid="where-text" aria-live="polite">
              {where ? <><span className="tabular">{where.lat.toFixed(5)}, {where.lon.toFixed(5)}</span> · {where.gnss && where.accuracy !== null ? t("report_location_gnss", { m: Math.round(where.accuracy) }) : t("rp_where_manual")}</> : null}
            </p>
            {errors.locate && <p className="text-sm text-warn-ink" role="status">{errors.locate}</p>}
            {errors.where && <p id="where-error" role="alert" className="text-sm font-semibold text-danger-ink" data-testid="where-error">{errors.where}</p>}
          </fieldset>

          <div>
            <label htmlFor="note" className="block text-base font-semibold">{t("rp_what")}</label>
            <p id="note-hint" className="text-sm text-ink-muted">{t("rp_what_hint")}</p>
            <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} rows={3} className={input} aria-describedby={`note-hint${errors.what ? " note-error" : ""}`} aria-invalid={errors.what ? true : undefined} data-testid="note" />
            <p className="tabular text-right text-xs text-ink-muted">{note.length}/140</p>
            {errors.what && <p id="note-error" role="alert" className="text-sm font-semibold text-danger-ink" data-testid="what-error">{errors.what}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="category" className="block text-sm font-semibold">{t("rp_category")}</label>
              <select id="category" value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className={input} data-testid="situation">
                {CATEGORIES.map((c) => <option key={c} value={c}>{t(`cat_${c}`)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="people" className="block text-sm font-semibold">{t("report_people")}</label>
              <select id="people" value={people} onChange={(e) => setPeople(e.target.value as typeof people)} className={input} data-testid="people">
                {PEOPLE.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>

          {errors.submit && <p role="alert" className="rounded-md bg-danger-bg p-3 text-sm text-danger-ink" data-testid="report-error">{errors.submit}</p>}
          <p role="status" aria-live="polite" className="text-sm text-ink-muted" data-testid="progress">{phase === "saving" ? t("rp_saving") : ""}</p>
          <button type="submit" disabled={busy} className="w-full rounded-md bg-action py-3 text-lg font-bold text-action-ink disabled:opacity-60" data-testid="submit">
            {busy ? t("report_submitting") : t("report_submit")}
          </button>
        </form>
      </main>
    </div>
  );
}
