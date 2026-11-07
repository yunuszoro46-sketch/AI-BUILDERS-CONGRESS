"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { citizenArea } from "@/lib/areas";
import { NotRemovableError, onServer, openQueue, type NewReport, type Queue, type StoredReport } from "@/lib/queue";
import { boundsCentre, citizenStatus, detectLang, reportStep, type Bounds } from "@/lib/report-view";
import { uiText } from "@/lib/strings";
import { browserLoopEnv, createSync, startSyncLoop } from "@/lib/sync";
import TeamPanel from "./TeamPanel";

// S7: the citizen's page. One-tap "report an emergency here" (location only after a tap, for that one report) or a short
// description with a place on the map. Every report is saved on this phone first (queue.ts) and the sync loop (sync.ts)
// takes it to POST /api/report while the page is open and online. The status shown is the phone's own copy mapped by
// citizenStatus(): it says "received" only after the server's receipt (N4). No AI content, no other report, no operations.

const MapView = dynamic(() => import("../map/MapView"), { ssr: false, loading: () => <div className="h-full w-full bg-canvas" /> });

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
// Owner, 7 Nov 2026: the map shows the area holding the citizen's location once there is one; before that the server's
// DEMO_AREA (next.config.ts). A location from the device is used wherever it is, inside an area or not.
const DEMO_AREA = process.env.DEMO_AREA;
const CATEGORIES = ["unknown", "trapped", "injured", "fire", "medical", "other"] as const;
const PEOPLE = ["", "1", "2-5", "6+"] as const; // "" = not sure: no count is sent
const input = "mt-1 w-full rounded-md border border-line-strong bg-raised px-3 py-2 text-base text-ink";
const secondary = "min-h-11 rounded-md border border-line-strong px-3 py-2 text-sm hover:bg-raised disabled:opacity-60";

type Where = { lat: number; lon: number; gnss: boolean; accuracy: number | null };
type Loop = { kick(): void; stop(): void };

// Asks the browser for a position. Called only from a tap (consent is per report).
function locateOnce(): Promise<Where> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("unsupported"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, gnss: true, accuracy: p.coords.accuracy }),
      reject,
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  });
}

export default function ReportPage() {
  const queue = useRef<Queue | null>(null);
  const loop = useRef<Loop | null>(null);
  const [noStorage, setNoStorage] = useState(false);
  const [mine, setMine] = useState<StoredReport[]>([]);
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null); // report id awaiting "Remove from this phone?"
  const [removing, setRemoving] = useState(false);
  const removingNow = useRef(false); // guards a double tap before the re-render disables the button
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const [note, setNote] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("unknown");
  const [people, setPeople] = useState<(typeof PEOPLE)[number]>("");
  const [where, setWhere] = useState<Where | null>(null);
  // The last device location on this page (kept after a save), so the map stays on the citizen's own area.
  const [located, setLocated] = useState<Where | null>(null);
  const area = citizenArea(located, DEMO_AREA);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [busy, setBusy] = useState<"sos" | "form" | null>(null);
  const [errors, setErrors] = useState<{ where?: string; what?: string; locate?: string; sos?: string; save?: string }>({});

  const refresh = useCallback(async () => {
    if (queue.current) setMine((await queue.current.list()).filter((r) => r.kind === "sos"));
  }, []);

  useEffect(() => {
    let live = true;
    const offOnline = () => loop.current?.kick();
    (async () => {
      try {
        const q = await openQueue();
        if (!live) return q.close();
        queue.current = q;
        await refresh();
        if (!live) return; // unmounted meanwhile: the cleanup has closed the queue
        const sync = createSync({ queue: q });
        // The transient "sending" flag: only while a run is under way, the browser is online and something waits here.
        const tracked = async () => {
          if (live && navigator.onLine) setSending((await q.listPending()).length > 0);
          try {
            return await sync();
          } finally {
            if (live) {
              setSending(false);
              await refresh();
            }
          }
        };
        loop.current = startSyncLoop({ sync: tracked, env: browserLoopEnv() });
        window.addEventListener("online", offOnline);
      } catch {
        if (live) setNoStorage(true);
      }
    })();
    return () => {
      live = false;
      loop.current?.stop();
      window.removeEventListener("online", offOnline);
      queue.current?.close();
    };
  }, [refresh]);

  async function save(r: NewReport): Promise<boolean> {
    const q = queue.current;
    if (!q) {
      setErrors((e) => ({ ...e, save: t("rp_no_storage") }));
      return false;
    }
    try {
      await q.save(r);
    } catch {
      setErrors((e) => ({ ...e, save: t("rp_no_storage") }));
      return false;
    }
    // Ask once that the browser keep this data; it may still be cleared, which the page says.
    try {
      if (!(await q.getMeta("persist_asked"))) {
        await q.setMeta("persist_asked", new Date().toISOString());
        await navigator.storage?.persist?.();
      }
    } catch {
      // not supported: the report is saved either way
    }
    await refresh();
    loop.current?.kick();
    requestAnimationFrame(() => document.getElementById("mine")?.focus());
    return true;
  }

  // One tap: the tap is the consent for this report's location. No location, no silent fallback: the form is offered.
  async function sosHere() {
    if (busy) return;
    setBusy("sos");
    setErrors({});
    try {
      const w = await locateOnce();
      setLocated(w);
      const saved = await save({ kind: "sos", lat: w.lat, lon: w.lon, accuracy_m: w.accuracy ?? 0, location_source: "gnss", situation: "unknown", lang: "en", app_version: "web-demo" }); // no people count: the citizen did not give one
      if (!saved) setErrors({ sos: t("rp_no_storage") });
    } catch {
      setErrors({ sos: t("rp_sos_no_location") });
      requestAnimationFrame(() => document.getElementById("where-legend")?.scrollIntoView({ block: "start" }));
    } finally {
      setBusy(null);
    }
  }

  async function useMyLocation() {
    setErrors((e) => ({ ...e, locate: undefined }));
    try {
      const w = await locateOnce();
      setWhere(w);
      setLocated(w);
      setErrors((e) => ({ ...e, where: undefined }));
    } catch {
      setErrors((e) => ({ ...e, locate: t("rp_sos_no_location") }));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next: typeof errors = {};
    if (!where) next.where = t("rp_where_missing");
    if (!note.trim() && category === "unknown") next.what = t("rp_what_required");
    setErrors(next);
    if (next.where || next.what || !where) {
      requestAnimationFrame(() => document.getElementById(next.what && !next.where ? "note" : "use-location")?.focus());
      return;
    }
    setBusy("form");
    const ok = await save({
      kind: "sos", // the stored contract's name for a citizen report
      lat: where.lat,
      lon: where.lon,
      accuracy_m: where.gnss && where.accuracy !== null ? where.accuracy : 0,
      location_source: where.gnss ? "gnss" : "manual",
      situation: category,
      ...(people ? { people } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      lang: detectLang(note), // read from the text, never asked
      app_version: "web-demo",
    });
    setBusy(null);
    if (ok) {
      // The next report needs its own location and consent.
      setNote("");
      setCategory("unknown");
      setPeople("");
      setWhere(null);
    }
  }

  // S7.1: remove a received report's copy from this phone. queue.ts checks the state again and refuses anything the
  // server does not have yet; the server's report is never touched.
  async function removeLocal(id: string) {
    if (removingNow.current || !queue.current) return;
    removingNow.current = true;
    setRemoving(true);
    try {
      await queue.current.removeReceived(id);
      setNotice({ text: t("rp_removed"), ok: true });
    } catch (e) {
      setNotice({ text: t(e instanceof NotRemovableError ? "rp_remove_changed" : "rp_remove_failed"), ok: false });
    }
    setConfirming(null);
    try {
      await refresh();
    } catch {
      // the list stays as last shown; the notice above already says what happened
    } finally {
      setRemoving(false);
      removingNow.current = false;
    }
    requestAnimationFrame(() => document.getElementById("remove-notice")?.focus());
  }

  // D1: an explicit retry of a refused report (same id, same body). If it cannot be marked, the list simply stays as it is.
  async function retry(id: string) {
    try {
      await queue.current?.retryAfterReview(id, new Date().toISOString());
    } catch {
      await refresh();
      return;
    }
    await refresh();
    loop.current?.kick();
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="border-b border-line bg-surface px-4 py-2">
        <h1 className="text-lg font-bold">{t("report_title")}</h1>
      </header>
      <main className="mx-auto max-w-2xl space-y-5 p-4">
        <section className="rounded-lg border-2 border-line-strong bg-surface p-4" aria-labelledby="call-999" data-testid="call-999">
          <h2 id="call-999" className="text-lg font-bold">{t("rp_999_title")}</h2>
          <p className="mt-1 text-sm">{t("rp_999_body")}</p>
          <a href="tel:999" className="mt-3 inline-flex min-h-12 items-center rounded-md border-2 border-ink px-5 text-lg font-bold" data-testid="call-999-link">{t("rp_999_call")}</a>
        </section>

        {noStorage && <p role="alert" className="rounded-md bg-danger-bg p-3 text-sm text-danger-ink" data-testid="no-storage">{t("rp_no_storage")}</p>}

        {/* Always present, so a screen reader announces the text when it appears. */}
        <p id="remove-notice" tabIndex={-1} role="status" className={notice ? `rounded-md p-3 text-sm outline-none ${notice.ok ? "bg-raised" : "bg-warn-bg text-warn-ink"}` : "sr-only"} data-testid="remove-notice">
          {notice?.text}
        </p>
        {mine.length > 0 && (
          <section aria-labelledby="mine" className="space-y-2" data-testid="mine">
            <h2 id="mine" tabIndex={-1} className="text-base font-semibold outline-none">{t("rp_mine_title")}</h2>
            {/* One live region for the newest report, so a sync run does not re-announce every row. */}
            <p role="status" className="sr-only" data-testid="mine-live">{(() => { const s = citizenStatus(mine[0], sending); return t(s.key, { time: s.time ?? "", reason: s.reason ?? "" }); })()}</p>
            <ul className="space-y-2">
              {mine.map((r) => {
                const s = citizenStatus(r, sending);
                const waiting = s.key === "cs_saved" || s.key === "cs_sending" || s.key === "cs_refused";
                return (
                  <li key={r.id} className={`rounded-md border p-3 text-sm ${waiting ? "border-dashed border-line-strong bg-raised" : "border-line bg-surface"}`} data-testid="my-report" data-status={s.key}>
                    <p className="font-medium">{r.note ?? t(r.situation && r.situation !== "unknown" ? `cat_${r.situation}` : "rp_situation_unknown")}</p>
                    <ol className="my-2 flex flex-wrap items-center gap-1 text-xs" aria-label={t("rp_steps")} data-testid="report-steps" data-step={reportStep(s.key).at}>
                      {(["rp_step_saved", "rp_step_received", "rp_step_seen"] as const).map((k, i) => {
                        const step = reportStep(s.key);
                        const done = i < step.at, now = i === step.at;
                        return (
                          <li key={k} aria-current={now ? "step" : undefined} className={`flex items-center gap-1 rounded-full border px-2 py-1 ${now ? (step.problem ? "border-danger-ink font-semibold text-danger-ink" : "border-ink bg-ink font-semibold text-canvas") : done ? "border-line bg-raised" : "border-dashed border-line text-ink-muted"}`}>
                            <span aria-hidden="true">{done ? "✓" : now ? (step.problem ? "!" : "●") : "○"}</span>
                            {t(k)}
                          </li>
                        );
                      })}
                    </ol>
                    <p data-testid="my-status">{t(s.key, { time: s.time ?? "", reason: s.reason ?? "" })}</p>
                    {s.key === "cs_refused" && <button type="button" className={`mt-2 ${secondary}`} onClick={() => retry(r.id)} data-testid="my-retry">{t("rp_retry")}</button>}
                    {onServer(r) && <TeamPanel reportId={r.id} lat={r.lat} lon={r.lon} />}
                    {onServer(r) && (confirming === r.id ? (
                      <div className="mt-2 space-y-2 rounded-md bg-raised p-2" role="group" aria-labelledby={`rm-${r.id}`} data-testid="remove-confirm">
                        <p id={`rm-${r.id}`}>{t("rp_remove_confirm")}</p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className={secondary} disabled={removing} onClick={() => removeLocal(r.id)} data-testid="remove-yes">{t("rp_remove_yes")}</button>
                          <button type="button" className={secondary} disabled={removing} autoFocus onClick={() => { setConfirming(null); requestAnimationFrame(() => document.getElementById(`remove-${r.id}`)?.focus()); }} data-testid="remove-no">{t("rp_remove_no")}</button>
                        </div>
                      </div>
                    ) : (
                      <button type="button" id={`remove-${r.id}`} className={`mt-2 ${secondary}`} disabled={removing} onClick={() => { setNotice(null); setConfirming(r.id); }} data-testid="remove">{t("rp_remove")}</button>
                    ))}
                    <p className="mt-1 text-xs text-ink-muted">{t("report_id_label")}: <span className="tabular break-all">{r.id}</span></p>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-ink-muted">{t("rp_mine_note")}</p>
            {mine.some((r) => r.state === "saved") && <p className="text-xs text-ink-muted" data-testid="kept-note">{t("rp_kept_note")}</p>}
          </section>
        )}

        <section className="space-y-2 rounded-lg bg-surface p-4" aria-labelledby="sos-h">
          <h2 id="sos-h" className="text-base font-semibold">{t("rp_sos_title")}</h2>
          <p id="sos-consent" className="text-sm text-ink-muted">{t("rp_sos_consent")}</p>
          <button type="button" onClick={sosHere} disabled={!!busy || noStorage} aria-describedby="sos-consent" className="min-h-14 w-full rounded-lg bg-action px-4 text-lg font-bold text-action-ink disabled:opacity-60" data-testid="sos">
            {busy === "sos" ? t("rp_sos_locating") : t("rp_sos_button")}
          </button>
          {errors.sos && <p role="alert" className="text-sm font-semibold text-warn-ink" data-testid="sos-error">{errors.sos}</p>}
        </section>

        <form onSubmit={submit} className="space-y-5" noValidate data-testid="report-form" aria-labelledby="detail-h">
          <h2 id="detail-h" className="text-base font-semibold">{t("rp_or_detail")}</h2>
          <p className="text-sm text-ink-muted">{t("rp_privacy")}</p>
          <fieldset className="space-y-2">
            <legend id="where-legend" className="text-base font-semibold">{t("report_where")}</legend>
            <p className="text-sm text-ink-muted">{t("rp_where_hint")}</p>
            <div className="h-64 overflow-hidden rounded-md border border-line-strong" data-testid="picker">
              <MapView area={area} mode="picker" pin={where} onBounds={setBounds} onPick={(lat, lon) => { setWhere({ lat, lon, gnss: false, accuracy: null }); setErrors((x) => ({ ...x, where: undefined })); }} me={where?.gnss ? { lat: where.lat, lon: where.lon, accuracy_m: where.accuracy } : null} />
            </div>
            <p className="text-xs text-ink-muted">{t("rp_location_consent")}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={useMyLocation} className={secondary} id="use-location" data-testid="use-location">{t("report_use_location")}</button>
              <button
                type="button"
                disabled={!bounds}
                onClick={() => {
                  const c = boundsCentre(bounds);
                  if (!c) return;
                  setWhere({ lat: c.lat, lon: c.lon, gnss: false, accuracy: null });
                  setErrors((x) => ({ ...x, where: undefined }));
                }}
                className={secondary}
                data-testid="pin-centre"
              >
                {t("rp_pin_centre")}
              </button>
            </div>
            <p className="text-sm text-ink-muted" data-testid="where-text" aria-live="polite">
              {where ? <><span className="tabular">{where.lat.toFixed(5)}, {where.lon.toFixed(5)}</span> · {where.gnss && where.accuracy !== null ? t("report_location_gnss", { m: Math.round(where.accuracy) }) : t("rp_where_manual")}</> : null}
            </p>
            {errors.locate && <p className="text-sm text-warn-ink" role="status">{errors.locate}</p>}
            {errors.where && <p role="alert" className="text-sm font-semibold text-danger-ink" data-testid="where-error">{errors.where}</p>}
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
                {PEOPLE.map((p) => <option key={p} value={p}>{p || t("cat_unknown")}</option>)}
              </select>
            </div>
          </div>

          {errors.save && <p role="alert" className="rounded-md bg-danger-bg p-3 text-sm text-danger-ink" data-testid="report-error">{errors.save}</p>}
          <button type="submit" disabled={!!busy || noStorage} className="w-full rounded-md bg-action py-3 text-lg font-bold text-action-ink disabled:opacity-60" data-testid="submit">
            {t("report_submit")}
          </button>
        </form>
      </main>
    </div>
  );
}
