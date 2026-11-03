"use client";

import { useCallback, useEffect, useState } from "react";

export type Me = { lat: number; lon: number };
export type Where = { status: "idle" } | { status: "locating" } | { status: "denied" } | { status: "fix"; me: Me };

// "Use my location", asked only after a tap. Nothing on the earthquake pages waits on it, and refusing it only hides
// distances. Shared by the list (W2) and the detail page (W3).
export function useLocate(): { where: Where; locate: () => void } {
  const [where, setWhere] = useState<Where>({ status: "idle" });
  const locate = useCallback(() => {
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
  }, []);
  return { where, locate };
}

// Re-renders every 30 s so ages ("5 min ago") stay right.
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
