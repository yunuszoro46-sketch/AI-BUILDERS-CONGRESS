"use client";

import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MapLibreMap, MapGeoJSONFeature } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { useEffect, useRef, useState } from "react";
import { parseGraph, type Graph } from "@/lib/graph";
import type { Bounds } from "@/lib/incident-filter";
import type { Priority } from "@/lib/assessment";
import { PRIORITY_RANK, priorityLetter, priorityToken } from "@/lib/incident-view";
import { circlePolygon } from "@/lib/location";
import { mapBuildDate, parseMapBuild } from "@/lib/map-build";
import { MAPLIBRE_WORKER_URL } from "@/lib/maplibre-worker";
import { ageText } from "@/lib/incident-view";
import { uiText } from "@/lib/strings";
import { areaFiles, openingCenter, styleForArea, type Area } from "@/lib/areas";
import { darkStyle, HAZARD_COLOR } from "@/lib/map-theme";
import { readToken } from "./tokens";
import { LEVELS, type Level } from "@/lib/flood";
import { buildingReasons, buildingRisk, type ExtentLevel } from "@/lib/flood-map";
import { EXTENT_COLOR, FLOOD_COLORS } from "@/lib/flood-view";

// The area map (S8a: any area). /report uses it in "picker" mode (light). /ops uses "workspace" mode (S8): the dark
// map, a short opening zoom from Dhaka, and separate layers that can be switched on and off: the 250 m report grid,
// incidents by priority (always with a letter, so colour is never the only signal; "AI" under markers and clusters
// whose priority is only the AI's suggestion), road hazards (purple: red, orange and yellow mean priority only),
// missions and the SIMULATED teams' bases, and landmark labels in English and, where OSM has it, Bangla (HTML markers). Tiles, glyphs and style are local (public/map), so the base map needs no internet. The
// area is fixed for one mount: a page that switches areas remounts this component (key = area id). Nothing here says
// an area is safe. Hazard lines come from /api/ops/hazards (coordinators) and the area's street graph.

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
let protocolRegistered = false;
function registerPmtiles() {
  if (protocolRegistered) return;
  maplibregl.setWorkerUrl(MAPLIBRE_WORKER_URL);
  maplibregl.addProtocol("pmtiles", new Protocol().tile);
  protocolRegistered = true;
}

type HazardApi = { edge_id: string; hazard_type: string; state: "received" | "confirmed"; received_at: string; report_count: number };
const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// S8: one marker per incident at the middle of its reports. Priority is the coordinator's, else the AI's suggestion,
// which is marked "AI" under the marker (never shown as a decision).
export type MapIncident = { id: string; lat: number; lon: number; priority: Priority | null; byAi: boolean };
// S8: a mission is drawn at its incident's location (no team positions are tracked); the label names the team, says
// SIMULATED and gives the state.
export type MapMission = { id: string; lat: number; lon: number; label: string; active: boolean };
// S8: a SIMULATED team's declared base (a fixed attribute, never a tracked position), labelled "SIMULATED base".
export type MapBase = { id: string; lat: number; lon: number; label: string };
export type MapLayers = { grid: boolean; incidents: boolean; hazards: boolean; missions: boolean; landmarks: boolean; surge?: boolean; flood?: boolean; extent?: boolean; buildings?: boolean };
type Landmark = { name: string; name_bn: string | null; lat: number; lon: number; kind: "place" | "ghat" };

const LAYER_IDS: Record<Exclude<keyof MapLayers, "landmarks" | "buildings">, string[]> = {
  grid: ["grid-fill", "grid-line", "grid-label"],
  flood: ["flood-fill", "flood-line"],
  extent: ["extent-fill", "extent-line"],
  surge: ["surge-line", "surge-label"],
  incidents: ["incident-clusters", "incident-cluster-count", "incident-cluster-ai", "incident-selected", "incident-points", "incident-letters", "incident-ai"],
  hazards: ["hazard-casing", "hazard-confirmed", "hazard-reported"],
  missions: ["mission-labels", "base-points", "base-labels"],
};

function baseFeatures(list: MapBase[] | null) {
  return { type: "FeatureCollection" as const, features: (list ?? []).map((b): GeoJSON.Feature => ({ type: "Feature", properties: { id: b.id, label: b.label }, geometry: { type: "Point", coordinates: [b.lon, b.lat] } })) };
}

function incidentFeatures(list: MapIncident[] | null) {
  return {
    type: "FeatureCollection" as const,
    features: (list ?? []).map((i): GeoJSON.Feature => ({
      type: "Feature",
      properties: { id: i.id, rank: PRIORITY_RANK[i.priority ?? "unknown"], letter: priorityLetter(i.priority), color: readToken(priorityToken(i.priority)), ai: i.byAi ? 1 : 0, hazard: 0 },
      geometry: { type: "Point", coordinates: [i.lon, i.lat] },
    })),
  };
}

function missionFeatures(list: MapMission[] | null) {
  return {
    type: "FeatureCollection" as const,
    features: (list ?? []).map((m): GeoJSON.Feature => ({ type: "Feature", properties: { id: m.id, label: m.label, active: m.active ? 1 : 0 }, geometry: { type: "Point", coordinates: [m.lon, m.lat] } })),
  };
}

function hazardFeatures(graph: Graph | null, hazards: HazardApi[]) {
  const edges = new Map(graph?.edges.map((e) => [e.id, e]) ?? []);
  const features: GeoJSON.Feature[] = [];
  for (const h of hazards) {
    const e = edges.get(h.edge_id);
    const u = e && graph?.nodes.get(e.u);
    const v = e && graph?.nodes.get(e.v);
    if (!e || !u || !v) continue; // a hazard whose street is missing from the graph is listed in the feed, not drawn
    // geom already runs from node u to node v; a straight street has none
    const coords = e.geom && e.geom.length >= 2 ? e.geom.map(([la, lo]) => [lo, la]) : [[u.lon, u.lat], [v.lon, v.lat]];
    features.push({
      type: "Feature",
      properties: { confirmed: h.state === "confirmed" ? 1 : 0, text: `Road ${h.hazard_type}: ${h.state === "confirmed" ? "confirmed by a coordinator" : "reported, not verified"}, ${ageText(h.received_at, Date.now())} (${h.report_count} report${h.report_count === 1 ? "" : "s"})` },
      geometry: { type: "LineString", coordinates: coords },
    });
  }
  return { type: "FeatureCollection" as const, features };
}

export type MapViewProps = {
  area: Area;
  mode?: "workspace" | "picker";
  incidents?: MapIncident[] | null;
  missions?: MapMission[] | null;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  onBounds?: (b: Bounds) => void;
  showHazards?: boolean;
  /** picker mode: the chosen spot, and the callback when the user taps the map */
  pin?: { lat: number; lon: number } | null;
  onPick?: (lat: number, lon: number) => void;
  me?: { lat: number; lon: number; accuracy_m: number | null } | null;
  stale?: boolean;
  loading?: boolean;
  /** S8 (/ops): the dark map with a short opening zoom from Dhaka, and these overlays */
  theme?: "light" | "dark";
  grid?: GeoJSON.FeatureCollection | null;
  /** S9a: the flood risk (forecast) cells, from lib/flood-view.ts */
  flood?: GeoJSON.FeatureCollection | null;
  /** M-E: unusual SOS surge cells, outlined in red (a priority signal), from lib/surge-view.ts */
  surge?: GeoJSON.FeatureCollection | null;
  /** M2: the likely flood extent (HAND) at the current water level, or null for none */
  extent?: GeoJSON.Geometry | null;
  /** M2: building risk inputs: each cell's level now and the current water level (lib/flood-map.ts buildingRisk) */
  buildings?: { levels: Record<string, Level>; extent: ExtentLevel } | null;
  /** M2: 3D buildings (fill-extrusion) and a pitched view */
  three?: boolean;
  bases?: MapBase[] | null;
  layers?: MapLayers;
};

export default function MapView({ area, mode = "workspace", incidents = null, missions = null, selectedId = null, onSelect, onBounds, showHazards = false, pin = null, onPick, me = null, stale = false, loading = false, theme = "light", grid = null, surge = null, flood = null, extent = null, buildings = null, three = false, bases = null, layers }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [buildDate, setBuildDate] = useState<string | null>(null);
  const [hazardsFailed, setHazardsFailed] = useState(false);
  // Latest props for handlers created once.
  const live = useRef({ incidents, missions, grid, flood, bases, layers, buildings, onSelect, onBounds, onPick, mode });
  live.current = { incidents, missions, grid, flood, bases, layers, buildings, onSelect, onBounds, onPick, mode };
  const landmarkRef = useRef<{ marker: maplibregl.Marker; kind: Landmark["kind"] }[]>([]);
  // M2: the area's buildings, loaded only when their layer is first switched on (Old Dhaka's file is 6 MB).
  const buildingRef = useRef<{ props: { id: string; cell: string | null; low: boolean; hand_m: number | null }[]; state: Map<string, number> } | null>(null);
  const [buildingsReady, setBuildingsReady] = useState(false);
  const dark = theme === "dark";

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    registerPmtiles();
    const container = containerRef.current;
    const { west, south, east, north } = area.bbox;
    let created: MapLibreMap | null = null;
    let ro: ResizeObserver | null = null;
    let cancelled = false;
    // The shared style, with its one source pointed at this area's pack.
    const start = (style: Parameters<typeof styleForArea>[0]) => {
      if (cancelled) return;
      const areaStyle = styleForArea(style, area.id);
      // The dark ops map opens over Dhaka (or over a far area itself) and zooms into the area once (skipped if the user prefers reduced motion).
      const opening = dark && !prefersReducedMotion();
      const map = new maplibregl.Map({
        container,
        style: (dark ? darkStyle(areaStyle as never) : areaStyle) as never,
        ...(opening ? { center: openingCenter(area), zoom: 11 } : { bounds: [[west, south], [east, north]] as [[number, number], [number, number]], fitBoundsOptions: { padding: 24 } }),
        minZoom: dark ? 10 : 12,
        maxZoom: 19,
        attributionControl: { compact: true },
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

      map.on("load", () => {
        const ink = readToken("--qs-p-ink"); // text on a priority colour
        const text = dark ? "#e6edf3" : "#12202c"; // text on the map itself; the light map stays light in dark mode, so not a token
        const halo = dark ? "#0d1117" : "#ffffff";
        map.addSource("me", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "me-accuracy", type: "fill", source: "me", filter: ["==", ["get", "kind"], "accuracy"], paint: { "fill-color": readToken("--qs-action"), "fill-opacity": 0.15 } });
        map.addLayer({ id: "me-dot", type: "circle", source: "me", filter: ["==", ["get", "kind"], "dot"], paint: { "circle-radius": 7, "circle-color": readToken("--qs-action"), "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });

        // S9a: the flood risk (forecast) cells, under the report grid. Colour and opacity rise with the level.
        map.addSource("flood", { type: "geojson", data: live.current.flood ?? { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "flood-fill", type: "fill", source: "flood", layout: { visibility: live.current.layers?.flood ? "visible" : "none" }, paint: { "fill-color": ["get", "color"], "fill-opacity": ["match", ["get", "level"], "very_high", 0.6, "high", 0.5, "moderate", 0.38, 0.25] } });
        map.addLayer({ id: "flood-line", type: "line", source: "flood", layout: { visibility: live.current.layers?.flood ? "visible" : "none" }, paint: { "line-color": ["get", "color"], "line-width": 0.8, "line-opacity": 0.8 } });

        // M2: the likely flood extent (HAND) at the current water level, above the risk cells.
        map.addSource("extent", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "extent-fill", type: "fill", source: "extent", layout: { visibility: live.current.layers?.extent ? "visible" : "none" }, paint: { "fill-color": EXTENT_COLOR, "fill-opacity": 0.4 } });
        map.addLayer({ id: "extent-line", type: "line", source: "extent", layout: { visibility: live.current.layers?.extent ? "visible" : "none" }, paint: { "line-color": "#93c5fd", "line-width": 1 } });

        // S8: the 250 m report grid, under everything else. Neutral greys only; the label carries the count.
        map.addSource("grid", { type: "geojson", data: live.current.grid ?? { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "grid-fill", type: "fill", source: "grid", paint: { "fill-color": dark ? "#c9d1d9" : "#4b5563", "fill-opacity": ["match", ["get", "state"], "reports", 0.22, "field", 0.08, 0] } });
        map.addLayer({ id: "grid-line", type: "line", source: "grid", paint: { "line-color": dark ? "#8b949e" : "#6b7280", "line-opacity": ["match", ["get", "state"], "field", 0.9, 0.35], "line-width": ["match", ["get", "state"], "field", 2, 0.6], "line-dasharray": ["literal", [2, 2]] } });
        map.addLayer({ id: "grid-label", type: "symbol", source: "grid", filter: ["!=", ["get", "label"], ""], layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 12, "text-allow-overlap": false }, paint: { "text-color": text, "text-halo-color": halo, "text-halo-width": 1.5, "text-opacity": 0.9 } });

        // M-E: surge cells, a red outline over the grid (red = priority), labelled with the count.
        map.addSource("surge", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "surge-line", type: "line", source: "surge", paint: { "line-color": readToken("--qs-p-urgent"), "line-width": 4 } });
        map.addLayer({ id: "surge-label", type: "symbol", source: "surge", layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 12, "text-allow-overlap": true }, paint: { "text-color": text, "text-halo-color": halo, "text-halo-width": 2 } });

        map.addSource("hazards", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "hazard-casing", type: "line", source: "hazards", paint: { "line-color": halo, "line-width": 9, "line-opacity": 0.9 } });
        // Confirmed = solid and wide; reported = dashed and narrower. Style, not just colour, carries the state.
        map.addLayer({ id: "hazard-confirmed", type: "line", source: "hazards", filter: ["==", ["get", "confirmed"], 1], paint: { "line-color": HAZARD_COLOR, "line-width": 6 } });
        map.addLayer({ id: "hazard-reported", type: "line", source: "hazards", filter: ["==", ["get", "confirmed"], 0], paint: { "line-color": HAZARD_COLOR, "line-width": 4, "line-dasharray": [1.2, 1.2] } });

        map.addSource("incidents", {
          type: "geojson",
          data: incidentFeatures(live.current.incidents),
          cluster: true,
          clusterRadius: 38,
          clusterMaxZoom: 16,
          clusterProperties: { maxRank: ["max", ["get", "rank"]], aiCount: ["+", ["get", "ai"]] },
        });
        const rankColor = ["match", ["get", "maxRank"], 4, readToken("--qs-p-urgent"), 3, readToken("--qs-p-high"), 2, readToken("--qs-p-medium"), 1, readToken("--qs-p-low"), readToken("--qs-p-unknown")] as never;
        map.addLayer({ id: "incident-clusters", type: "circle", source: "incidents", filter: ["has", "point_count"], paint: { "circle-radius": ["step", ["get", "point_count"], 17, 10, 22, 50, 28], "circle-color": rankColor, "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
        map.addLayer({ id: "incident-cluster-count", type: "symbol", source: "incidents", filter: ["has", "point_count"], layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Regular"], "text-size": 14, "text-allow-overlap": true }, paint: { "text-color": ink } });
        // A cluster holding any incident whose priority is only the AI's suggestion keeps the "AI" mark.
        map.addLayer({ id: "incident-cluster-ai", type: "symbol", source: "incidents", filter: ["all", ["has", "point_count"], [">", ["get", "aiCount"], 0]], layout: { "text-field": t("op_ai_mark"), "text-font": ["Noto Sans Regular"], "text-size": 12, "text-offset": [0, 2.3], "text-allow-overlap": true }, paint: { "text-color": text, "text-halo-color": halo, "text-halo-width": 2 } });
        map.addLayer({ id: "incident-selected", type: "circle", source: "incidents", filter: ["==", ["get", "id"], ""], paint: { "circle-radius": 20, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": readToken("--qs-focus"), "circle-stroke-width": 4 } });
        map.addLayer({ id: "incident-points", type: "circle", source: "incidents", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": 12, "circle-color": ["get", "color"], "circle-stroke-color": "#ffffff", "circle-stroke-width": ["case", ["==", ["get", "hazard"], 1], 4, 2.5] } });
        map.addLayer({ id: "incident-letters", type: "symbol", source: "incidents", filter: ["!", ["has", "point_count"]], layout: { "text-field": ["get", "letter"], "text-font": ["Noto Sans Regular"], "text-size": 13, "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": ink } });
        map.addLayer({ id: "incident-ai", type: "symbol", source: "incidents", filter: ["all", ["!", ["has", "point_count"]], ["==", ["get", "ai"], 1]], layout: { "text-field": t("op_ai_mark"), "text-font": ["Noto Sans Regular"], "text-size": 12, "text-offset": [0, 1.7], "text-allow-overlap": true }, paint: { "text-color": text, "text-halo-color": halo, "text-halo-width": 2 } });
        map.addSource("missions", { type: "geojson", data: missionFeatures(live.current.missions) });
        map.addLayer({ id: "mission-labels", type: "symbol", source: "missions", layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 12, "text-anchor": "bottom", "text-offset": [0, -1.4], "text-allow-overlap": true, "text-max-width": 14 }, paint: { "text-color": text, "text-halo-color": halo, "text-halo-width": 2, "text-opacity": ["case", ["==", ["get", "active"], 1], 1, 0.6] } });
        map.addSource("bases", { type: "geojson", data: baseFeatures(live.current.bases) });
        map.addLayer({ id: "base-points", type: "circle", source: "bases", paint: { "circle-radius": 6, "circle-color": halo, "circle-stroke-color": text, "circle-stroke-width": 2 } });
        map.addLayer({ id: "base-labels", type: "symbol", source: "bases", layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 12, "text-anchor": "left", "text-offset": [0.9, 0], "text-max-width": 12 }, paint: { "text-color": text, "text-halo-color": halo, "text-halo-width": 2 } });
        // Labels sit to the right of the dot: below it, a dot near the bottom edge put its label under the copyright box;
        // above it, the person's pin covered it when the team was close.

        map.on("click", "incident-points", (e) => {
          const id = e.features?.[0]?.properties?.id;
          if (typeof id === "string") live.current.onSelect?.(id);
        });
        map.on("click", "incident-clusters", async (e) => {
          const f = e.features?.[0] as MapGeoJSONFeature | undefined;
          const clusterId = f?.properties?.cluster_id;
          if (f === undefined || typeof clusterId !== "number") return;
          const zoom = await (map.getSource("incidents") as GeoJSONSource).getClusterExpansionZoom(clusterId);
          map.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom, duration: prefersReducedMotion() ? 0 : 400 });
        });
        // S9a: a flood cell's level and reasons, unless the tap was on a marker above it.
        map.on("click", "flood-fill", (e) => {
          const above = map.queryRenderedFeatures(e.point, { layers: ["incident-points", "incident-clusters", "hazard-confirmed", "hazard-reported", "buildings-2d", "buildings-3d"].filter((l) => map.getLayer(l)) });
          const text = e.features?.[0]?.properties?.text;
          if (!above.length && typeof text === "string") new maplibregl.Popup({ closeButton: true, maxWidth: "280px" }).setLngLat(e.lngLat).setText(text).addTo(map);
        });
        for (const layer of ["hazard-confirmed", "hazard-reported"]) {
          map.on("click", layer, (e) => {
            const text = e.features?.[0]?.properties?.text;
            if (typeof text === "string") new maplibregl.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat(e.lngLat).setText(text).addTo(map);
          });
        }
        for (const layer of ["incident-points", "incident-clusters", "hazard-confirmed", "hazard-reported"]) {
          map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
        }
        map.on("click", (e) => {
          if (live.current.mode !== "picker") return;
          live.current.onPick?.(e.lngLat.lat, e.lngLat.lng);
        });
        const emit = () => {
          const b = map.getBounds();
          live.current.onBounds?.({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
        };
        map.on("moveend", emit);
        emit();
        if (opening) {
          map.fitBounds([[west, south], [east, north]], { padding: 24, duration: 2200 });
          // After the opening, keep the coordinator on the area (there are no tiles around it) and fit any resize missed.
          map.once("moveend", () => {
            openingDone = true;
            map.setMinZoom(12);
            if (!touched) map.fitBounds([[west, south], [east, north]], { padding: 24, animate: false });
          });
        }
        setLoaded(true);
      });

      // The panel beside the map changes size with the window; keep the canvas in step.
      // Until the person moves the map, a resize also re-fits the area, so a large panel never leaves it small in the middle.
      let touched = false;
      let openingDone = !opening; // until the opening zoom ends, a resize must not jump straight to the area
      const touch = (e: { originalEvent?: unknown }) => { if (e.originalEvent) touched = true; };
      map.on("dragstart", touch);
      map.on("zoomstart", touch);
      ro = new ResizeObserver(() => {
        map.resize();
        if (!touched && openingDone && !map.isMoving()) map.fitBounds([[west, south], [east, north]], { padding: 24, animate: false });
      });
      ro.observe(container);
      mapRef.current = map;
      created = map;
    };
    fetch("/map/style.json").then((r) => r.json()).then(start).catch(() => {});
    return () => {
      cancelled = true;
      ro?.disconnect();
      created?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetch(areaFiles(area.id).build).then((r) => r.json()).then((j) => { const b = parseMapBuild(j); if (b) setBuildDate(mapBuildDate(b)); }).catch(() => {});
  }, [area.id]);

  // Report markers: a failed refresh leaves the markers it had (the parent keeps the last list).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    (map.getSource("incidents") as GeoJSONSource | undefined)?.setData(incidentFeatures(incidents));
  }, [incidents, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    (map.getSource("missions") as GeoJSONSource | undefined)?.setData(missionFeatures(missions));
  }, [missions, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    (map.getSource("grid") as GeoJSONSource | undefined)?.setData(grid ?? { type: "FeatureCollection", features: [] });
  }, [grid, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    (map.getSource("flood") as GeoJSONSource | undefined)?.setData(flood ?? { type: "FeatureCollection", features: [] });
  }, [flood, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    (map.getSource("bases") as GeoJSONSource | undefined)?.setData(baseFeatures(bases));
  }, [bases, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    (map.getSource("surge") as GeoJSONSource | undefined)?.setData(surge ?? { type: "FeatureCollection", features: [] });
  }, [surge, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    (map.getSource("extent") as GeoJSONSource | undefined)?.setData(extent ? { type: "Feature", properties: {}, geometry: extent } : { type: "FeatureCollection", features: [] });
  }, [extent, loaded]);

  // M2: buildings. Loaded once, when their layer is first on; two layers over one source: flat (2D) and extruded (3D).
  // Colour comes from feature state "r" (0-3, the building's risk level, lib/flood-map.ts buildingRisk), so a time step
  // changes only the buildings whose level changed; the file is never parsed again.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || !layers?.buildings || buildingRef.current) return;
    let alive = true;
    fetch(`/map/areas/${area.id}/buildings.geojson`).then((r) => r.json()).then((fc: GeoJSON.FeatureCollection) => {
      if (!alive || map.getSource("buildings")) return;
      buildingRef.current = { props: fc.features.map((f) => f.properties as { id: string; cell: string | null; low: boolean; hand_m: number | null }), state: new Map() };
      map.addSource("buildings", { type: "geojson", data: fc, promoteId: "id" });
      const color: maplibregl.ExpressionSpecification = ["match", ["coalesce", ["feature-state", "r"], -1], 0, FLOOD_COLORS.low, 1, FLOOD_COLORS.moderate, 2, FLOOD_COLORS.high, 3, FLOOD_COLORS.very_high, "#30363d"];
      const before = map.getLayer("grid-fill") ? "grid-fill" : undefined;
      map.addLayer({ id: "buildings-2d", type: "fill", source: "buildings", minzoom: 14, paint: { "fill-color": color, "fill-opacity": 0.85, "fill-outline-color": "#0d1117" } }, before);
      // Height: OSM building:levels × 3 m where mapped, else 2 storeys (6 m) assumed (said in the legend).
      map.addLayer({ id: "buildings-3d", type: "fill-extrusion", source: "buildings", minzoom: 14, paint: { "fill-extrusion-color": color, "fill-extrusion-height": ["*", ["coalesce", ["get", "levels"], 2], 3], "fill-extrusion-opacity": 0.9 } });
      // Invariant 11: a tapped building says its level and why (lib/flood-map.ts buildingReasons).
      for (const layer of ["buildings-2d", "buildings-3d"]) {
        map.on("click", layer, (e) => {
          const p = e.features?.[0]?.properties as { cell?: string; low?: boolean; hand_m?: number | null } | undefined;
          const b = live.current.buildings;
          if (!p || !b) return;
          const facts = { low: p.low === true, hand_m: typeof p.hand_m === "number" ? p.hand_m : null };
          const cell = (p.cell && b.levels[p.cell]) || "low";
          const level = buildingRisk(cell, facts, b.extent);
          const text = `${uiText("fm_b_title", "en", { level: uiText(`fl_level_${level}`, "en") ?? level })}: ${buildingReasons(cell, facts, b.extent).map((r) => uiText(r.key, "en", r.vars)).join("; ")}`;
          new maplibregl.Popup({ closeButton: true, maxWidth: "280px" }).setLngLat(e.lngLat).setText(text).addTo(map);
        });
      }
      setBuildingsReady(true);
    }).catch(() => {});
    return () => { alive = false; };
  }, [layers?.buildings, loaded, area.id]);

  useEffect(() => {
    const map = mapRef.current;
    const b = buildingRef.current;
    if (!map || !loaded || !buildingsReady || !b) return;
    for (const p of b.props) {
      const r = buildings ? LEVELS.indexOf(buildingRisk((p.cell && buildings.levels[p.cell]) || "low", p, buildings.extent)) : -1;
      if (b.state.get(p.id) === r) continue;
      b.state.set(p.id, r);
      if (r < 0) map.removeFeatureState({ source: "buildings", id: p.id }, "r");
      else map.setFeatureState({ source: "buildings", id: p.id }, { r });
    }
  }, [buildings, buildingsReady, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    const on = !!layers?.buildings;
    if (map.getLayer("buildings-2d")) map.setLayoutProperty("buildings-2d", "visibility", on && !three ? "visible" : "none");
    if (map.getLayer("buildings-3d")) map.setLayoutProperty("buildings-3d", "visibility", on && three ? "visible" : "none");
    const pitch = on && three ? 50 : 0;
    if (map.getPitch() !== pitch) map.easeTo({ pitch, duration: prefersReducedMotion() ? 0 : 500 });
  }, [layers?.buildings, three, loaded, buildingsReady]);

  // Landmarks: HTML markers (Bangla is never put in map tiles). Ghats only from zoom 16, so the area view stays legible.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || mode !== "workspace") return;
    let alive = true;
    const showGhats = () => { for (const l of landmarkRef.current) if (l.kind === "ghat") l.marker.getElement().style.visibility = map.getZoom() >= 16 ? "visible" : "hidden"; };
    fetch(areaFiles(area.id).landmarks).then((r) => r.json()).then((list: Landmark[]) => {
      if (!alive) return;
      landmarkRef.current = list.map((l) => {
        const el = document.createElement("div");
        el.className = `qs-landmark qs-landmark-${l.kind}`;
        const en = document.createElement("span");
        en.textContent = l.name;
        el.appendChild(en);
        if (l.name_bn) {
          const bn = document.createElement("span");
          bn.lang = "bn";
          bn.textContent = l.name_bn;
          el.appendChild(bn);
        }
        if (live.current.layers && !live.current.layers.landmarks) el.style.display = "none"; // switched off before they loaded
        return { marker: new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([l.lon, l.lat]).addTo(map), kind: l.kind };
      });
      showGhats();
    }).catch(() => {});
    map.on("zoomend", showGhats);
    return () => {
      alive = false;
      map.off("zoomend", showGhats);
      for (const l of landmarkRef.current) l.marker.remove();
      landmarkRef.current = [];
    };
  }, [loaded, mode, area.id]);

  // Layer switches (S8): each overlay can be hidden on its own; nothing is merged into one score.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || !layers) return;
    for (const [key, ids] of Object.entries(LAYER_IDS)) {
      for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", layers[key as keyof typeof LAYER_IDS] ? "visible" : "none");
    }
    for (const l of landmarkRef.current) l.marker.getElement().style.display = layers.landmarks ? "" : "none";
  }, [layers, loaded]);

  // Selected marker ring, and fly to it.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    map.setFilter("incident-selected", ["==", ["get", "id"], selectedId ?? ""]);
    const sel = selectedId ? incidents?.find((i) => i.id === selectedId) : null;
    if (sel) map.easeTo({ center: [sel.lon, sel.lat], zoom: Math.max(map.getZoom(), 16), duration: prefersReducedMotion() ? 0 : 500 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, loaded]);

  // Hazard overlay (/api/ops/hazards, coordinators only + the area's street graph). An unreadable feed shows a notice, never "no hazards".
  useEffect(() => {
    if (!loaded || !showHazards) return;
    let alive = true;
    let graph: Graph | null = null;
    const load = async () => {
      try {
        graph ??= parseGraph(await (await fetch(areaFiles(area.id).graph)).json());
        const res = await fetch("/api/ops/hazards", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { hazards: HazardApi[] };
        if (!alive) return;
        (mapRef.current?.getSource("hazards") as GeoJSONSource | undefined)?.setData(hazardFeatures(graph, body.hazards));
        setHazardsFailed(false);
      } catch {
        if (alive) setHazardsFailed(true);
      }
    };
    void load();
    const timer = setInterval(load, 10_000);
    return () => { alive = false; clearInterval(timer); };
  }, [loaded, showHazards, area.id]);

  // Picker pin and "me" dot.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markerRef.current?.remove();
    markerRef.current = null;
    if (pin) {
      const el = document.createElement("div");
      el.className = "qs-pin";
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", "Chosen location");
      markerRef.current = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([pin.lon, pin.lat]).addTo(map);
    }
  }, [pin]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    const features: GeoJSON.Feature[] = me ? [{ type: "Feature", properties: { kind: "dot" }, geometry: { type: "Point", coordinates: [me.lon, me.lat] } }] : [];
    if (me && me.accuracy_m !== null) features.unshift({ type: "Feature", properties: { kind: "accuracy" }, geometry: circlePolygon(me.lat, me.lon, me.accuracy_m) });
    (map.getSource("me") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
    if (me && mode === "picker") map.easeTo({ center: [me.lon, me.lat], zoom: Math.max(map.getZoom(), 16), duration: prefersReducedMotion() ? 0 : 400 });
  }, [me, loaded, mode]);

  return (
    <div className="relative h-full w-full bg-canvas">
      <div
        ref={containerRef}
        style={{ position: "absolute", inset: 0 }}
        role="application"
        aria-label={mode === "picker" ? `Map of ${area.name}. Tap to choose the location of the incident.` : `Map of ${area.name} with incident markers. Use the list to select incidents with the keyboard.`}
        data-testid="map"
        data-map-loaded={loaded ? "1" : "0"}
      />
      {(!loaded || loading) && (
        <div role="status" className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-fit rounded-md bg-surface px-3 py-1.5 text-sm text-ink shadow-panel" data-testid="map-loading">
          {t("map_loading")}
        </div>
      )}
      {stale && (
        <div role="status" data-testid="feed-stale" className="absolute bottom-8 left-3 max-w-[70%] rounded-md bg-warn-bg px-3 py-1.5 text-sm text-warn-ink shadow-panel">
          {t("map_stale")}
        </div>
      )}
      {hazardsFailed && showHazards && (
        <div role="status" data-testid="hazards-failed" className="absolute bottom-16 left-3 max-w-[70%] rounded-md bg-warn-bg px-3 py-1.5 text-sm text-warn-ink shadow-panel">
          {t("map_hazards_failed")}
        </div>
      )}
      {buildDate && (
        <div data-testid="map-built" className="absolute bottom-1 left-3 rounded-sm bg-surface/90 px-1.5 text-xs text-ink-muted">
          {t("map_built", { date: buildDate })}
        </div>
      )}
      <style jsx global>{`
        .qs-pin {
          width: 24px;
          height: 24px;
          border-radius: 50% 50% 50% 0;
          background: var(--qs-action);
          border: 3px solid #fff;
          transform: rotate(-45deg);
          box-shadow: var(--shadow-panel);
        }
        .qs-landmark {
          display: flex;
          flex-direction: column;
          align-items: center;
          padding: 2px 6px;
          border-radius: 4px;
          background: rgba(13, 17, 23, 0.78);
          color: #e6edf3;
          font-size: 12px;
          line-height: 1.25;
          white-space: nowrap;
          pointer-events: none;
        }
        .qs-landmark-ghat {
          font-size: 12px;
          background: rgba(31, 111, 184, 0.85);
        }
        .maplibregl-popup-content {
          background: var(--qs-surface);
          color: var(--qs-ink);
          font-size: 14px;
        }
      `}</style>
    </div>
  );
}
