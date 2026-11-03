"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { openQueue } from "@/lib/queue";
import { parseQuakeFeedWire, type QuakeFeedWire } from "@/lib/quakes";

const SAVED_KEY = "quakes_last";

export type QuakesState = {
  feed: QuakeFeedWire | null;
  /** true when the copy on screen is older than the latest attempt: the gateway or this device could not refresh it */
  stale: boolean;
  /** true until the first attempt to reach the gateway has finished */
  loading: boolean;
};

// Shows the copy saved on this device straight away, then asks /api/quakes every 60 s while the tab is visible.
// A failed refresh keeps what is on screen and marks it stale; it never clears the list and never turns into
// "no earthquakes" (invariant 10). IndexedDB failing (private mode, blocked) only means no saved copy.
export function useQuakes(everyMs = 60_000): QuakesState {
  const [state, setState] = useState<QuakesState>({ feed: null, stale: false, loading: true });
  const alive = useRef(true);
  const feedRef = useRef<QuakeFeedWire | null>(null);

  const show = useCallback((feed: QuakeFeedWire | null, stale: boolean, loading: boolean) => {
    if (!alive.current) return;
    feedRef.current = feed;
    setState({ feed, stale, loading });
  }, []);

  useEffect(() => {
    alive.current = true;

    const saveCopy = async (body: unknown) => {
      try {
        const queue = await openQueue();
        await queue.setMeta(SAVED_KEY, JSON.stringify(body));
      } catch {
        // no storage: the next visit simply has no saved copy
      }
    };

    const load = async () => {
      try {
        const res = await fetch("/api/quakes", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const body: unknown = await res.json();
        const feed = parseQuakeFeedWire(body);
        if (!feed) throw new Error("not a feed");
        show(feed, feed.stale, false);
        void saveCopy(body);
      } catch {
        // Keep what is shown. Only the stale flag and the loading flag change.
        show(feedRef.current, true, false);
      }
    };

    const start = async () => {
      try {
        const queue = await openQueue();
        const raw = await queue.getMeta(SAVED_KEY);
        const saved = raw ? parseQuakeFeedWire(JSON.parse(raw)) : null;
        // The first fetch has not answered yet. Do not overwrite a fresher copy that arrived while storage was opening.
        if (saved && feedRef.current === null) show(saved, false, true);
      } catch {
        // no saved copy
      }
      await load();
    };

    const tick = () => {
      if (!document.hidden) void load();
    };
    void start();
    const timer = setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      alive.current = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [everyMs, show]);

  return state;
}
