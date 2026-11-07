// T05: when the map pack was built, read from /map/areas/<id>/build.json (written by `npm run area`; S8a).
export type MapBuild = { built_at: string };

export function parseMapBuild(x: unknown): MapBuild | null {
  if (!x || typeof x !== "object") return null;
  const b = (x as Record<string, unknown>).built_at;
  if (typeof b !== "string" || Number.isNaN(Date.parse(b))) return null;
  return { built_at: b };
}

export function mapBuildDate(b: MapBuild): string | null {
  const t = Date.parse(b.built_at);
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}
