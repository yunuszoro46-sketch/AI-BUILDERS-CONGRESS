"use client";

import { useEffect, useState } from "react";
import { fixFromPosition, type Fix } from "@/lib/location";

export type GeoState =
  | { status: "unsupported"; fix: null }
  | { status: "locating"; fix: null }
  | { status: "denied"; fix: null }
  | { status: "unavailable"; fix: Fix | null } // a later error after an earlier fix keeps the last fix
  | { status: "fix"; fix: Fix };

// watchPosition with high accuracy, as plan item 4 asks. The last fix is kept when a later read
// fails, and is marked as such by the status; it is never silently presented as fresh.
export function useGeolocation(): GeoState {
  const [state, setState] = useState<GeoState>({ status: "locating", fix: null });

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setState({ status: "unsupported", fix: null });
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => setState({ status: "fix", fix: fixFromPosition(pos) }),
      (err) =>
        setState((prev) =>
          err.code === err.PERMISSION_DENIED ? { status: "denied", fix: null } : { status: "unavailable", fix: prev.fix },
        ),
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  return state;
}
