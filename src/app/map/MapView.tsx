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
import { areaFiles, styleForArea, type Area } from "@/lib/areas";
import { readToken } from "./tokens";

// The area map (S8a: any area). /report uses it in "picker" mode; /ops shows the selected area, and its "workspace"
// mode (incident markers coloured by priority, always with a letter so colour is never the only signal, and hazard
// lines) is what S8 builds on. Tiles, glyphs and style are local (public/map), so the base map needs no internet. The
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
      properties: { confirmed: h.state === "confirmed" ? 1 : 0, text: `Road ${h.hazard_type}: ${h.state === "confirmed" ? "confirmed by a verifier" : "reported, not verified"}, ${ageText(h.received_at, Date.now())} (${h.report_count} report${h.report_count === 1 ? "" : "s"})` },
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
};

export default function MapView({ area, mode = "workspace", incidents = null, missions = null, selectedId = null, onSelect, onBounds, showHazards = false, pin = null, onPick, me = null, stale = false, loading = false }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [buildDate, setBuildDate] = useState<string | null>(null);
  const [hazardsFailed, setHazardsFailed] = useState(false);
  // Latest props for handlers created once.
  const live = useRef({ incidents, missions, onSelect, onBounds, onPick, mode });
  live.current = { incidents, missions, onSelect, onBounds, onPick, mode };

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
      const map = new maplibregl.Map({
        container,
        style: styleForArea(style, area.id) as never,
        bounds: [[west, south], [east, north]],
        fitBoundsOptions: { padding: 24 },
        minZoom: 12,
        maxZoom: 19,
        attributionControl: { compact: true },
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

      map.on("load", () => {
        const ink = readToken("--qs-p-ink");
        map.addSource("me", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "me-accuracy", type: "fill", source: "me", filter: ["==", ["get", "kind"], "accuracy"], paint: { "fill-color": readToken("--qs-action"), "fill-opacity": 0.15 } });
        map.addLayer({ id: "me-dot", type: "circle", source: "me", filter: ["==", ["get", "kind"], "dot"], paint: { "circle-radius": 7, "circle-color": readToken("--qs-action"), "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });

        map.addSource("hazards", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        const haz = readToken("--qs-p-high");
        map.addLayer({ id: "hazard-casing", type: "line", source: "hazards", paint: { "line-color": "#ffffff", "line-width": 9, "line-opacity": 0.9 } });
        // Confirmed = solid and wide; reported = dashed and narrower. Style, not just colour, carries the state.
        map.addLayer({ id: "hazard-confirmed", type: "line", source: "hazards", filter: ["==", ["get", "confirmed"], 1], paint: { "line-color": haz, "line-width": 6 } });
        map.addLayer({ id: "hazard-reported", type: "line", source: "hazards", filter: ["==", ["get", "confirmed"], 0], paint: { "line-color": haz, "line-width": 4, "line-dasharray": [1.2, 1.2] } });

        map.addSource("incidents", {
          type: "geojson",
          data: incidentFeatures(live.current.incidents),
          cluster: true,
          clusterRadius: 38,
          clusterMaxZoom: 16,
          clusterProperties: { maxRank: ["max", ["get", "rank"]] },
        });
        const rankColor = ["match", ["get", "maxRank"], 4, readToken("--qs-p-urgent"), 3, readToken("--qs-p-high"), 2, readToken("--qs-p-medium"), 1, readToken("--qs-p-low"), readToken("--qs-p-unknown")] as never;
        map.addLayer({ id: "incident-clusters", type: "circle", source: "incidents", filter: ["has", "point_count"], paint: { "circle-radius": ["step", ["get", "point_count"], 17, 10, 22, 50, 28], "circle-color": rankColor, "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
        map.addLayer({ id: "incident-cluster-count", type: "symbol", source: "incidents", filter: ["has", "point_count"], layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Regular"], "text-size": 14, "text-allow-overlap": true }, paint: { "text-color": ink } });
        map.addLayer({ id: "incident-selected", type: "circle", source: "incidents", filter: ["==", ["get", "id"], ""], paint: { "circle-radius": 20, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": readToken("--qs-focus"), "circle-stroke-width": 4 } });
        map.addLayer({ id: "incident-points", type: "circle", source: "incidents", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": 12, "circle-color": ["get", "color"], "circle-stroke-color": "#ffffff", "circle-stroke-width": ["case", ["==", ["get", "hazard"], 1], 4, 2.5] } });
        map.addLayer({ id: "incident-letters", type: "symbol", source: "incidents", filter: ["!", ["has", "point_count"]], layout: { "text-field": ["get", "letter"], "text-font": ["Noto Sans Regular"], "text-size": 13, "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": ink } });
        map.addLayer({ id: "incident-ai", type: "symbol", source: "incidents", filter: ["all", ["!", ["has", "point_count"]], ["==", ["get", "ai"], 1]], layout: { "text-field": "AI", "text-font": ["Noto Sans Regular"], "text-size": 11, "text-offset": [0, 1.7], "text-allow-overlap": true }, paint: { "text-color": ink, "text-halo-color": "#ffffff", "text-halo-width": 2 } });
        map.addSource("missions", { type: "geojson", data: missionFeatures(live.current.missions) });
        map.addLayer({ id: "mission-labels", type: "symbol", source: "missions", layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 12, "text-anchor": "bottom", "text-offset": [0, -1.4], "text-allow-overlap": true, "text-max-width": 14 }, paint: { "text-color": ink, "text-halo-color": "#ffffff", "text-halo-width": 2, "text-opacity": ["case", ["==", ["get", "active"], 1], 1, 0.6] } });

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
        setLoaded(true);
      });

      // The panel beside the map changes size with the window; keep the canvas in step.
      // Until the person moves the map, a resize also re-fits the area, so a large panel never leaves it small in the middle.
      let touched = false;
      const touch = (e: { originalEvent?: unknown }) => { if (e.originalEvent) touched = true; };
      map.on("dragstart", touch);
      map.on("zoomstart", touch);
      ro = new ResizeObserver(() => {
        map.resize();
        if (!touched) map.fitBounds([[west, south], [east, north]], { padding: 24, animate: false });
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
        .maplibregl-popup-content {
          background: var(--qs-surface);
          color: var(--qs-ink);
          font-size: 14px;
        }
      `}</style>
    </div>
  );
}
