// W2: the gateway's copy of the USGS earthquake feed. Server side only.
//
// Owns: fetching the feed (timeout, one attempt per interval, one shared in-flight request) and keeping the last good
// copy. Must not: throw, log a response body, or ever turn a failed fetch into an empty list. Invariant 10: with no
// connection the answer is the last copy marked stale, or nothing at all; never "no earthquakes".
// To extend: add a second source by calling it from get() and merging into the same QuakeFeed shape.

import { errorCode } from "./http";
import { parseUsgsFeed, trimToDays, USGS_FEED_URL, type QuakeFeed } from "./quakes";

// W3: the list, the map and the statistics all cover the same 14 days.
export const FEED_DAYS = 14;

export type QuakeFeedResult = { feed: QuakeFeed | null; stale: boolean };

type Options = {
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  now?: () => Date;
  timeoutMs?: number;
  minIntervalMs?: number;
};

class UpstreamError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "UpstreamError";
  }
}

export function createQuakeFeed(options: Options = {}): { get(): Promise<QuakeFeedResult> } {
  // fetch is looked up per call, not captured here, so a test (or a runtime) that replaces globalThis.fetch is honoured.
  const fetchImpl = options.fetchImpl ?? ((url: string, init?: RequestInit) => fetch(url, init));
  const now = options.now ?? (() => new Date());
  const timeoutMs = options.timeoutMs ?? 5000;
  const minIntervalMs = options.minIntervalMs ?? 60_000;

  let lastGood: QuakeFeed | null = null;
  let lastAttemptAt: number | null = null;
  let lastFailed = false;
  let inFlight: Promise<QuakeFeedResult> | null = null;

  const result = (): QuakeFeedResult => ({ feed: lastGood, stale: lastFailed || lastGood === null });

  async function attempt(): Promise<QuakeFeedResult> {
    try {
      const res = await fetchImpl(USGS_FEED_URL, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
      if (!res.ok) throw new UpstreamError(`HTTP_${res.status}`);
      const parsed = parseUsgsFeed(await res.json());
      if (!parsed) throw new UpstreamError("BAD_FEED");
      const fetchedAt = now();
      const quakes = trimToDays(parsed.quakes, parsed.generatedMs ?? fetchedAt.getTime(), FEED_DAYS);
      lastGood = { source: "USGS", source_url: USGS_FEED_URL, fetched_at: fetchedAt.toISOString(), quakes };
      lastFailed = false;
    } catch (err) {
      lastFailed = true;
      console.error(`[quakeshield] /api/quakes upstream ${errorCode(err)}`);
    }
    return result();
  }

  return {
    get() {
      if (inFlight) return inFlight;
      const t = now().getTime();
      if (lastAttemptAt !== null && t - lastAttemptAt < minIntervalMs) return Promise.resolve(result());
      lastAttemptAt = t;
      inFlight = attempt().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}

let current = createQuakeFeed();
export const quakeFeed = { get: () => current.get() };
export function resetQuakeFeedForTests(): void {
  current = createQuakeFeed();
}
