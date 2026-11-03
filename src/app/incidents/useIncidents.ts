"use client";

import { useEffect, useState } from "react";
import type { IncidentWire } from "@/lib/incident-view";

// Polls the responder feed every 5 s. A failed refresh keeps the last list and says when it was fetched; it never
// clears the list (a failed poll is not "no reports").
export function useIncidents(everyMs = 5000) {
  const [incidents, setIncidents] = useState<IncidentWire[] | null>(null);
  const [asOf, setAsOf] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const res = await fetch("/api/incidents", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { as_of: string; incidents: IncidentWire[] };
        if (!live) return;
        setIncidents(body.incidents);
        setAsOf(body.as_of);
        setStale(false);
      } catch {
        if (live) setStale(true);
      }
    };
    void load();
    const timer = setInterval(load, everyMs);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [everyMs]);
  return { incidents, asOf, stale };
}
