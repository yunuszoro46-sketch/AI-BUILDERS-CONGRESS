import { json, methodNotAllowed, optionsHandler, unavailable } from "@/lib/http";
import { quakeFeed } from "@/lib/quake-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The latest earthquakes from USGS, fetched by the gateway and kept as a last good copy. Public, no PIN, never cached.
// With no copy at all it answers 503 feed_unavailable, never an empty list (invariant 10).
export async function GET() {
  try {
    const { feed, stale } = await quakeFeed.get();
    if (!feed) return json({ error: "feed_unavailable" }, 503);
    return json({ ...feed, stale });
  } catch (err) {
    return unavailable("/api/quakes", err);
  }
}

const notAllowed = methodNotAllowed("GET, HEAD, OPTIONS");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("GET, HEAD, OPTIONS");
