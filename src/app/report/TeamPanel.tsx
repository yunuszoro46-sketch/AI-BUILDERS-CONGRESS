"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { areaAt } from "@/lib/areas";
import { uiText } from "@/lib/strings";
import { canSignal, clockOffsetMs, teamLine, type CitizenMission } from "@/lib/team-view";
import SignalOverlay from "../components/SignalOverlay";

// S8b (owner, 7 Nov 2026; invariant 7 as amended): under a report the server has received, the team on its way to it.
// Asks GET /api/status/:id (the report id is the key) every 5 s while this page is open and online; shows the team
// (SIMULATED), the estimated distance and time, how old the last update is, a small map with the person's pin and the
// team's dot, and, when the team is near or on site, "Signal the team". English and Bangla. Saving a report never
// depends on any of this (invariant 3).

const MapView = dynamic(() => import("../map/MapView"), { ssr: false, loading: () => <div className="h-full w-full bg-canvas" /> });
const en = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const bn = (key: string, vars?: Record<string, string | number>) => uiText(key, "bn", vars) ?? "";
const POLL_MS = 5000;
const RESIGNAL_MS = 15_000; // while signalling, tell the team again so its alert stays fresh

export default function TeamPanel({ reportId, lat, lon }: { reportId: string; lat: number; lon: number }) {
  const [mission, setMission] = useState<CitizenMission | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [offset, setOffset] = useState(0); // gateway clock minus this phone's clock: ages use the gateway's clock
  const [signalling, setSignalling] = useState(false);
  const [signalFailed, setSignalFailed] = useState(false);

  useEffect(() => {
    let live = true;
    const load = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const res = await fetch(`/api/status/${reportId}`, { cache: "no-store" }).catch(() => null);
      if (!live || !res?.ok) return;
      const body = (await res.json().catch(() => null)) as { mission?: CitizenMission | null; server_time?: string } | null;
      if (!live || !body) return;
      setMission(body.mission ?? null);
      setOffset(clockOffsetMs(body.server_time, Date.now()));
    };
    void load();
    const poll = setInterval(load, POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { live = false; clearInterval(poll); clearInterval(tick); };
  }, [reportId]);

  // Signalling ends by itself when the team can no longer be signalled (the mission moved on or ended).
  const signalOk = canSignal(mission);
  useEffect(() => { if (!signalOk) { setSignalling(false); setSignalFailed(false); } }, [signalOk]);

  useEffect(() => {
    if (!signalling) return;
    // 409: the team is no longer en route or on site; the next poll changes the screen. Only a network failure is shown.
    const send = () => fetch(`/api/signal/${reportId}`, { method: "POST" }).then((r) => setSignalFailed(!r.ok && r.status !== 409)).catch(() => setSignalFailed(true));
    void send();
    const again = setInterval(send, RESIGNAL_MS);
    return () => clearInterval(again);
  }, [signalling, reportId]);

  const line = teamLine(mission, now + offset);
  if (!mission || !line) return null;
  const active = mission.state === "en_route" || mission.state === "on_site";
  const pos = mission.team_position;
  const area = areaAt(lat, lon);
  return (
    <section className="mt-3 space-y-2 rounded-md border-2 border-ink p-3" data-testid="team-panel" data-state={mission.state}>
      <p className="text-xs font-semibold uppercase tracking-wide">{en("tv_simulated")} · <span lang="bn">{bn("tv_simulated")}</span></p>
      {/* Only the headline is a live region: it changes when the team's state does, not every second. */}
      <div aria-live="polite">
        <p className="text-lg font-bold" data-testid="team-headline">{en(line.headline.key, line.headline.vars)}</p>
        <p lang="bn" className="text-base">{bn(line.headline.key, line.headline.vars)}</p>
      </div>
      {line.detail && (
        <p data-testid="team-distance">
          {en(line.detail.key, line.detail.vars)} · <span lang="bn">{bn(line.detail.key, line.detail.vars)}</span>
        </p>
      )}
      {line.age && (
        <p className={line.age.stale ? "rounded-md bg-warn-bg px-2 py-1 text-warn-ink" : "text-sm text-ink-muted"} data-testid="team-age" data-stale={line.age.stale ? "1" : "0"}>
          {en(line.age.key, line.age.vars)} · <span lang="bn">{bn(line.age.key, line.age.vars)}</span>
        </p>
      )}
      {active && pos && (
        <>
          <p className="text-xs text-ink-muted">{en(`tv_pos_${pos.source}`)} · <span lang="bn">{bn(`tv_pos_${pos.source}`)}</span></p>
          <div className="h-56 overflow-hidden rounded-md border border-line-strong" data-testid="team-map">
            <MapView key={`${area.id}-${reportId}`} area={area} mode="workspace" pin={{ lat, lon }} bases={[{ id: "team", lat: pos.lat, lon: pos.lon, label: en("tv_team_dot", { team: mission.team }) }]} /* map labels stay English (CLAUDE.md); Bangla is in the legend */ layers={{ grid: false, incidents: false, hazards: false, missions: true, landmarks: false }} />
          </div>
          <p className="text-xs text-ink-muted">{en("tv_your_pin")} (<span lang="bn">{bn("tv_your_pin")}</span>): ● · {en("tv_team_dot", { team: mission.team })}: ○</p>
        </>
      )}
      {signalOk && (
        <div className="space-y-1">
          <button type="button" onClick={() => setSignalling(true)} className="min-h-16 w-full rounded-xl bg-action px-4 text-xl font-bold text-action-ink" data-testid="team-signal">
            {en("tv_signal")} · <span lang="bn">{bn("tv_signal")}</span>
          </button>
          <p className="text-xs text-ink-muted">{en("tv_signal_note")} · <span lang="bn">{bn("tv_signal_note")}</span></p>
          {signalFailed && <p role="status" className="text-sm text-warn-ink">{en("tv_signal_failed")} · <span lang="bn">{bn("tv_signal_failed")}</span></p>}
        </div>
      )}
      {signalling && <SignalOverlay onStop={() => setSignalling(false)} />}
    </section>
  );
}
