"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { areaAt, areaFiles, distanceM } from "@/lib/areas";
import { parseGraph } from "@/lib/graph";
import { ageText } from "@/lib/incident-view";
import { uiText } from "@/lib/strings";
import { teamShort, walkPoints } from "@/lib/team-view";

// S8b (owner, 7 Nov 2026): on a mission card, what the team needs to find the person: the person's signal (with the
// place of their report), the straight-line distance from the team (an estimate), a small map, and two switches while
// en route — share this phone's GPS, or the SIMULATED demo walk along the streets from the team's base. Positions go to
// POST /api/ops/missions/:id/position; the server accepts them only while the mission is en route.

const MapView = dynamic(() => import("../map/MapView"), { ssr: false, loading: () => <div className="h-full w-full bg-canvas" /> });
const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const SIGNAL_FRESH_MS = 3 * 60_000; // an alert older than this is shown as history, not as "now"
const GPS_EVERY_MS = 5000;
const WALK_EVERY_MS = 3000;
const WALK_STEP_M = 40;

export type ToolMission = {
  id: string; status: string; team: string;
  incident: { reports: { lat: number; lon: number }[] };
  position: { lat: number; lon: number; source: "gps" | "simulated"; at: string } | null;
  signal: { at: string; lat: number; lon: number } | null;
  base: { lat: number; lon: number; label: string } | null;
};

const share = (missionId: string, lat: number, lon: number, source: "gps" | "simulated") =>
  fetch(`/api/ops/missions/${missionId}/position`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lat, lon, source }) }).then((r) => r.ok).catch(() => false);

export default function TeamTools({ m, now }: { m: ToolMission; now: number }) {
  const [mode, setMode] = useState<"off" | "gps" | "walk">("off");
  const [gpsFailed, setGpsFailed] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const enRoute = m.status === "en_route";
  const person = m.signal ?? m.incident.reports[0] ?? null;
  const team = m.position ?? m.base;
  const lastSent = useRef(0);

  // GPS: only while switched on and en route; watchPosition, sent at most every few seconds.
  useEffect(() => {
    if (mode !== "gps" || !enRoute) return;
    if (!navigator.geolocation) { setGpsFailed(true); setMode("off"); return; }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        if (Date.now() - lastSent.current < GPS_EVERY_MS) return;
        lastSent.current = Date.now();
        void share(m.id, p.coords.latitude, p.coords.longitude, "gps").then((ok) => setShareFailed(!ok));
      },
      () => { setGpsFailed(true); setMode("off"); },
      { enableHighAccuracy: true },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [mode, enRoute, m.id]);

  // SIMULATED walk: from the team's last position (or its base) to the person, along the area's streets. Starts again
  // from where the team is when the person's place changes (a new signal).
  const toLat = person?.lat, toLon = person?.lon;
  useEffect(() => {
    if (mode !== "walk" || !enRoute || toLat === undefined || toLon === undefined) return;
    const to = { lat: toLat, lon: toLon };
    const start = m.position ?? m.base;
    if (!start) return;
    let live = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    fetch(areaFiles(areaAt(to.lat, to.lon).id).graph).then((r) => r.json()).then((json) => {
      if (!live) return;
      const points = walkPoints(parseGraph(json), start, to, WALK_STEP_M);
      if (!points) return setShareFailed(true);
      let i = 1;
      timer = setInterval(() => {
        if (i >= points.length) { if (timer) clearInterval(timer); return; }
        void share(m.id, points[i].lat, points[i].lon, "simulated").then((ok) => live && setShareFailed(!ok));
        i++;
      }, WALK_EVERY_MS);
    }).catch(() => live && setShareFailed(true));
    return () => { live = false; if (timer) clearInterval(timer); };
    // The start is read once per walk on purpose: the walk's own positions come back through the poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, enRoute, m.id, toLat, toLon]);

  useEffect(() => { if (!enRoute) { setMode("off"); setShareFailed(false); } }, [enRoute]);

  if (m.status !== "en_route" && m.status !== "on_site" && m.status !== "completion_reported") return null;
  const fresh = m.signal && now - Date.parse(m.signal.at) < SIGNAL_FRESH_MS;
  const area = person ? areaAt(person.lat, person.lon) : null;
  return (
    <section className="space-y-2" data-testid="field-team-tools">
      {m.signal && (
        <div className={`rounded-lg p-3 ${fresh ? "bg-danger-bg text-danger-ink" : "bg-raised"}`} data-testid="field-signal" data-fresh={fresh ? "1" : "0"}>
          {/* Announced once per new signal (keyed by its time); the age below is not a live region. */}
          <p key={m.signal.at} role={fresh ? "alert" : undefined} className={fresh ? "text-lg font-bold" : "text-base font-medium"}>
            {t("fd_signalling", { lat: m.signal.lat.toFixed(5), lon: m.signal.lon.toFixed(5) })}
          </p>
          <p className="text-sm">{t("fd_signal_age", { age: ageText(m.signal.at, now) })}</p>
        </div>
      )}
      {person && team && <p className="text-base font-medium" data-testid="field-person-distance">{t("fd_person", { m: Math.round(distanceM(person.lat, person.lon, team.lat, team.lon)) })}</p>}
      {person && area && (
        <div className="h-56 overflow-hidden rounded-md border border-line-strong" data-testid="field-map">
          <MapView key={`${area.id}-${m.id}`} area={area} mode="workspace" pin={person} bases={team ? [{ id: "team", lat: team.lat, lon: team.lon, label: `${teamShort(m.team)} · ${t(m.position ? `tv_pos_${m.position.source}` : "tv_pos_base")}` }] : []} layers={{ grid: false, incidents: false, hazards: false, missions: true, landmarks: true }} />
        </div>
      )}
      {enRoute && (
        <div className="space-y-2 rounded-md border border-line p-3">
          <label className="flex min-h-12 items-center gap-3 text-base">
            <input type="checkbox" className="h-6 w-6" checked={mode === "gps"} onChange={(e) => { setGpsFailed(false); setMode(e.target.checked ? "gps" : "off"); }} data-testid="field-gps" />
            {t("fd_gps")}
          </label>
          <p className="text-xs text-ink-muted">{t("fd_gps_note")}</p>
          {gpsFailed && <p role="status" className="text-sm text-warn-ink">{t("fd_gps_failed")}</p>}
          <label className="flex min-h-12 items-center gap-3 text-base">
            <input type="checkbox" className="h-6 w-6" checked={mode === "walk"} onChange={(e) => setMode(e.target.checked ? "walk" : "off")} data-testid="field-demo-walk" />
            {t("fd_demo_walk")}
          </label>
          <p className="text-xs text-ink-muted">{t("fd_demo_note")}</p>
          {shareFailed && <p role="status" className="text-sm text-warn-ink" data-testid="field-share-failed">{t("fd_share_failed")}</p>}
        </div>
      )}
    </section>
  );
}
