// S8 part 2: the dark operations map (spec §6). Pure; safe in the browser.
//
// Owns: the colours of the base map in /ops. Red, orange and yellow are kept for priority markers, so roads and land are
// neutral greys, and there is no green; water (the Buriganga) is a clear blue. Layers, sources, filters and layout are
// never changed, so the map shows the same features as the light map in /report.

// Road hazards on the ops map: magenta-purple, not a priority colour and apart from the hospital icon (#a78bfa).
export const HAZARD_COLOR = "#e879f9";

type Layer = { id: string; paint?: Record<string, unknown> };
type Style = { layers: Layer[] };

const DARK: Record<string, Record<string, unknown>> = {
  background: { "background-color": "#12161b" },
  green: { "fill-color": "#1b2027", "fill-opacity": 0.9 },
  water: { "fill-color": "#1f6fb8" },
  "water-line": { "line-color": "#2f7fc6", "line-width": 2 },
  buildings: { "fill-color": "#242a31", "fill-outline-color": "#2e353d" },
  "road-casing": { "line-color": "#0b0e12" },
  road: { "line-color": ["match", ["get", "class"], "major", "#6b7480", "medium", "#555d68", "minor", "#3f4650", "#3f4650"] },
  "road-label": { "text-color": "#c3cad2", "text-halo-color": "#12161b", "text-halo-width": 1.2 },
  poi: { "circle-color": ["match", ["get", "class"], "hospital", "#a78bfa", "police", "#60a5fa", "fire_station", "#7dd3fc", "#8b949e"], "circle-stroke-color": "#12161b" },
  "poi-label": { "text-color": "#aab3bd", "text-halo-color": "#12161b", "text-halo-width": 1.2 },
  "place-label": { "text-color": "#8f99a3", "text-halo-color": "#12161b", "text-halo-width": 1.5 },
};

export function darkStyle<S extends Style>(style: S): S {
  return { ...style, layers: style.layers.map((l) => (DARK[l.id] ? { ...l, paint: { ...l.paint, ...DARK[l.id] } } : l)) };
}
