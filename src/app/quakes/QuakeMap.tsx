"use client";

import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MapLibreMap, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { ageText } from "@/lib/incident-view";
import { MAPLIBRE_WORKER_URL } from "@/lib/maplibre-worker";
import { magnitudeBand, type Quake } from "@/lib/quakes";
import { uiText } from "@/lib/strings";
import { readToken } from "../map/tokens";

// The earthquake map: a bundled world outline (public/map/world.json, Natural Earth, public domain) with one circle per
// earthquake. Circle size, colour and the printed number all show magnitude, so colour is never the only signal.
// The outline is a static file, so the map draws with no internet; the circles come from the same list as the list view.
// Colours are the --qs-mag-* tokens read at run time (MapLibre paint values cannot use CSS variables).

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const prefersDark = () => typeof window !== "undefined" && !window.matchMedia("(prefers-color-scheme: light)").matches;
let workerSet = false;

function quakeFeatures(quakes: readonly Quake[]) {
  return {
    type: "FeatureCollection" as const,
    features: quakes.map((q): GeoJSON.Feature => ({
      type: "Feature",
      properties: { id: q.id, mag: q.mag, band: magnitudeBand(q.mag) },
      geometry: { type: "Point", coordinates: [q.lon, q.lat] },
    })),
  };
}

function popupContent(q: Quake): HTMLElement {
  // Built from text nodes only: the place name comes from the feed and is never treated as markup.
  const box = document.createElement("div");
  const line = (text: string, bold = false) => {
    const p = document.createElement("p");
    p.textContent = text;
    if (bold) p.style.fontWeight = "600";
    box.appendChild(p);
  };
  line(t("qk_mag_label", { mag: q.mag.toFixed(1) }), true);
  line(q.place ?? t("qk_place_unknown"));
  line(`${ageText(q.time, Date.now())} · ${t("qk_depth", { km: Math.round(q.depth_km * 10) / 10 })}`);
  if (q.url) {
    const a = document.createElement("a");
    a.href = q.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = t("qk_open_source");
    a.style.textDecoration = "underline";
    box.appendChild(a);
  }
  return box;
}

const LEGEND = [
  { band: 1, label: "<3" },
  { band: 2, label: "3–4" },
  { band: 3, label: "4–5" },
  { band: 4, label: "5–6" },
  { band: 5, label: "6+" },
] as const;

// `focus` (W3 detail page): centre on one earthquake and give the map its own label.
export default function QuakeMap({ quakes, focus, label }: { quakes: readonly Quake[]; focus?: { lat: number; lon: number }; label?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [loaded, setLoaded] = useState(false);
  // The map is rebuilt when the system switches between light and dark, so the circle colours follow.
  const [dark, setDark] = useState(prefersDark);
  const live = useRef({ quakes, focus });
  live.current = { quakes, focus };

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => setDark(!mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;
    if (!workerSet) {
      maplibregl.setWorkerUrl(MAPLIBRE_WORKER_URL);
      workerSet = true;
    }
    const bandColor = ["match", ["get", "band"], 1, readToken("--qs-mag-1"), 2, readToken("--qs-mag-2"), 3, readToken("--qs-mag-3"), 4, readToken("--qs-mag-4"), readToken("--qs-mag-5")] as never;
    const style: StyleSpecification = {
      version: 8,
      glyphs: "/map/glyphs/{fontstack}/{range}.pbf",
      sources: {
        world: { type: "geojson", data: "/map/world.json" },
        quakes: { type: "geojson", data: quakeFeatures(live.current.quakes) },
      },
      layers: [
        { id: "sea", type: "background", paint: { "background-color": readToken("--qs-map-sea") } },
        { id: "land", type: "fill", source: "world", paint: { "fill-color": readToken("--qs-map-land") } },
        { id: "borders", type: "line", source: "world", paint: { "line-color": readToken("--qs-map-border"), "line-width": 0.8 } },
        {
          id: "quake-circles",
          type: "circle",
          source: "quakes",
          // Stronger earthquakes are drawn first, so a small one is never hidden under a large one.
          layout: { "circle-sort-key": ["-", ["get", "mag"]] },
          paint: {
            "circle-radius": ["+", 4, ["*", 3, ["get", "band"]]],
            "circle-color": bandColor,
            "circle-opacity": 0.92,
            "circle-stroke-color": readToken("--qs-surface"),
            "circle-stroke-width": 1.5,
          },
        },
        {
          id: "quake-labels",
          type: "symbol",
          source: "quakes",
          minzoom: 3,
          layout: {
            "text-field": ["number-format", ["get", "mag"], { "min-fraction-digits": 1, "max-fraction-digits": 1 }],
            "text-font": ["Noto Sans Regular"],
            "text-size": 11,
            "text-allow-overlap": true,
          },
          paint: { "text-color": readToken("--qs-p-ink") },
        },
      ],
    };
    const map = new maplibregl.Map({
      container: containerRef.current,
      style,
      center: live.current.focus ? [live.current.focus.lon, live.current.focus.lat] : [90.4, 23.8],
      zoom: live.current.focus ? 4 : 3,
      minZoom: 1,
      maxZoom: 8,
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("load", () => setLoaded(true));
    map.on("click", "quake-circles", (e) => {
      const id = e.features?.[0]?.properties?.id;
      const q = live.current.quakes.find((x) => x.id === id);
      if (q) new maplibregl.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat([q.lon, q.lat]).setDOMContent(popupContent(q)).addTo(map);
    });
    map.on("mouseenter", "quake-circles", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "quake-circles", () => (map.getCanvas().style.cursor = ""));
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);
    mapRef.current = map;
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      setLoaded(false);
    };
  }, [dark]);

  useEffect(() => {
    if (!loaded) return;
    (mapRef.current?.getSource("quakes") as GeoJSONSource | undefined)?.setData(quakeFeatures(quakes));
  }, [quakes, loaded]);

  return (
    // Fills the wrapper in QuakesView (relative, flex-1, min height). `h-full` would collapse: a flex item that only has
    // a min-height gives its child no definite height to take a percentage of.
    <div className="absolute inset-0 bg-canvas">
      <div
        ref={containerRef}
        style={{ position: "absolute", inset: 0 }}
        role="application"
        aria-label={label ?? "Earthquake map. The list view has the same earthquakes and works with the keyboard."}
        data-testid="quake-map"
        data-map-loaded={loaded ? "1" : "0"}
      />
      {!loaded && (
        <div role="status" className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-fit rounded-md bg-surface px-3 py-1.5 text-sm text-ink shadow-panel">
          {t("map_loading")}
        </div>
      )}
      <div className="pointer-events-none absolute bottom-6 left-3 rounded-md bg-surface/95 px-2.5 py-2 text-xs text-ink shadow-panel" data-testid="quake-legend">
        <p className="mb-1.5 text-ink-muted">{t("qk_mag_legend")}</p>
        <ul className="flex items-end gap-2.5">
          {LEGEND.map(({ band, label }) => (
            <li key={band} className="flex flex-col items-center gap-0.5">
              <span
                aria-hidden="true"
                className="block rounded-full border border-surface"
                style={{ width: 8 + 6 * band, height: 8 + 6 * band, background: `var(--qs-mag-${band})` }}
              />
              <span className="tabular">{label}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="pointer-events-none absolute bottom-1 left-3 right-3 truncate rounded-sm bg-surface/90 px-1.5 text-xs text-ink-muted">{t("qk_attribution")}</p>
    </div>
  );
}
