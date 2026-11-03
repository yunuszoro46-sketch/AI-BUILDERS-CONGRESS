"use client";

import Link from "next/link";
import * as maplibregl from "maplibre-gl";
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  MapMouseEvent,
  MapTouchEvent,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { useEffect, useRef, useState } from "react";
import {
  accuracyBannerNeeded,
  circlePolygon,
  manualFix,
  type Fix,
} from "@/lib/location";
import { priorityColor, type IncidentWire } from "@/lib/incident-view";
import { mapBuildDate, parseMapBuild } from "@/lib/map-build";
import { MAPLIBRE_WORKER_URL } from "@/lib/maplibre-worker";
import { uiText, type Lang } from "@/lib/strings";
import { WARD } from "@/lib/ward";
import { IncidentDetail } from "../incidents/IncidentDetail";
import { useIncidents } from "../incidents/useIncidents";
import { useGeolocation } from "./useGeolocation";

// The ward map. Tiles, glyphs and style are local (public/map), so the base map needs no internet. Report markers
// come from the gateway feed and are coloured by AI priority; they are unverified suggestions, never a safe-area claim.

const LONG_PRESS_MS = 600;
let protocolRegistered = false;

function registerPmtiles() {
  if (protocolRegistered) return;
  maplibregl.setWorkerUrl(MAPLIBRE_WORKER_URL);
  const protocol = new Protocol();
  maplibregl.addProtocol("pmtiles", protocol.tile);
  protocolRegistered = true;
}

function meFeatures(fix: Fix | null) {
  if (!fix) return { type: "FeatureCollection" as const, features: [] };
  const features: GeoJSON.Feature[] = [
    {
      type: "Feature",
      properties: { kind: "dot" },
      geometry: { type: "Point", coordinates: [fix.lon, fix.lat] },
    },
  ];
  if (fix.accuracy_m !== null) {
    features.unshift({
      type: "Feature",
      properties: { kind: "accuracy" },
      geometry: circlePolygon(fix.lat, fix.lon, fix.accuracy_m),
    });
  }
  return { type: "FeatureCollection" as const, features };
}

function incidentFeatures(list: IncidentWire[] | null) {
  return {
    type: "FeatureCollection" as const,
    features: (list ?? []).map((i): GeoJSON.Feature => ({
      type: "Feature",
      properties: { id: i.id, color: priorityColor(i.assessment?.status === "ok" ? i.assessment.assessment.priority : null), hazard: i.kind === "hazard" ? 1 : 0 },
      geometry: { type: "Point", coordinates: [i.lon, i.lat] },
    })),
  };
}

export default function MapView({ lang = "bn" }: { lang?: Lang }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pinMarkerRef = useRef<maplibregl.Marker | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [pin, setPin] = useState<Fix | null>(null);
  const [buildDate, setBuildDate] = useState<string | null>(null);
  const geo = useGeolocation();
  const { incidents, stale } = useIncidents();
  const [selected, setSelected] = useState<string | null>(null);
  const incidentsRef = useRef<IncidentWire[] | null>(null);
  incidentsRef.current = incidents;
  const t = (
    key: Parameters<typeof uiText>[0],
    vars?: Record<string, string | number>,
  ) => uiText(key, lang, vars) ?? "";

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    registerPmtiles();
    const { west, south, east, north } = WARD.bbox;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "/map/style.json",
      bounds: [
        [west, south],
        [east, north],
      ],
      fitBoundsOptions: { padding: 16 },
      minZoom: 12,
      maxZoom: 19,
      attributionControl: { compact: true },
    });
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );
    map.on("load", () => {
      map.addSource("me", { type: "geojson", data: meFeatures(null) });
      map.addLayer({
        id: "me-accuracy",
        type: "fill",
        source: "me",
        filter: ["==", ["get", "kind"], "accuracy"],
        paint: { "fill-color": "#1d4ed8", "fill-opacity": 0.15 },
      });
      map.addLayer({
        id: "me-accuracy-line",
        type: "line",
        source: "me",
        filter: ["==", ["get", "kind"], "accuracy"],
        paint: {
          "line-color": "#1d4ed8",
          "line-width": 1.5,
          "line-opacity": 0.6,
        },
      });
      map.addLayer({
        id: "me-dot",
        type: "circle",
        source: "me",
        filter: ["==", ["get", "kind"], "dot"],
        paint: {
          "circle-radius": 7,
          "circle-color": "#1d4ed8",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2.5,
        },
      });
      map.addSource("incidents", { type: "geojson", data: incidentFeatures(incidentsRef.current) });
      map.addLayer({
        id: "incident-markers",
        type: "circle",
        source: "incidents",
        paint: {
          "circle-radius": 9,
          "circle-color": ["get", "color"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": ["case", ["==", ["get", "hazard"], 1], 4, 2],
        },
      });
      map.on("click", "incident-markers", (e) => {
        const id = e.features?.[0]?.properties?.id;
        if (typeof id === "string") setSelected(id);
      });
      map.on("mouseenter", "incident-markers", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "incident-markers", () => (map.getCanvas().style.cursor = ""));
      setLoaded(true);
    });

    // Long-press (mouse or touch) drops the manual pin at that point. Any movement cancels it.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cancel = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const start = (e: MapMouseEvent | MapTouchEvent) => {
      cancel();
      const { lng, lat } = e.lngLat;
      timer = setTimeout(() => {
        timer = null;
        setPin(manualFix(lat, lng, new Date()));
      }, LONG_PRESS_MS);
    };
    map.on("mousedown", start);
    map.on("touchstart", start);
    for (const ev of [
      "mousemove",
      "mouseup",
      "touchmove",
      "touchend",
      "dragstart",
      "zoomstart",
    ] as const)
      map.on(ev, cancel);
    map.on("contextmenu", (e: MapMouseEvent) => {
      e.preventDefault();
      setPin(manualFix(e.lngLat.lat, e.lngLat.lng, new Date()));
    });

    mapRef.current = map;
    return () => {
      cancel();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Show when the map pack was built (T05). Silent if the file cannot be read.
  useEffect(() => {
    fetch("/map/build.json")
      .then((r) => r.json())
      .then((j) => {
        const b = parseMapBuild(j);
        if (b) setBuildDate(mapBuildDate(b));
      })
      .catch(() => {});
  }, []);

  // Draw the GNSS fix: dot and accuracy circle, always both when accuracy is known.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    (map.getSource("me") as GeoJSONSource | undefined)?.setData(
      meFeatures(geo.fix),
    );
  }, [geo.fix, loaded]);

  // Draw the report markers whenever the feed changes. A failed refresh keeps the markers it had.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    (map.getSource("incidents") as GeoJSONSource | undefined)?.setData(incidentFeatures(incidents));
  }, [incidents, loaded]);

  // Draw or remove the manual pin.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    pinMarkerRef.current?.remove();
    pinMarkerRef.current = null;
    if (pin) {
      const el = document.createElement("div");
      el.className = "qs-pin";
      el.setAttribute("aria-label", t("manual_pin"));
      pinMarkerRef.current = new maplibregl.Marker({
        element: el,
        anchor: "bottom",
      })
        .setLngLat([pin.lon, pin.lat])
        .addTo(map);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  const current = incidents?.find((i) => i.id === selected) ?? null;

  // Banner text: one line, always honest about what the location is.
  let banner: { text: string; tone: "warn" | "info" } | null = null;
  if (pin)
    banner = {
      text: `${t("manual_pin")}. ${t("manual_pin_hint")}`,
      tone: "info",
    };
  else if (geo.status === "locating")
    banner = { text: t("locating"), tone: "info" };
  else if (geo.status === "denied")
    banner = { text: t("location_denied"), tone: "warn" };
  else if (
    geo.status === "unsupported" ||
    (geo.status === "unavailable" && !geo.fix)
  )
    banner = { text: t("no_fix"), tone: "warn" };
  else if (geo.fix && accuracyBannerNeeded(geo.fix.accuracy_m)) {
    banner = {
      text: t("low_accuracy", { m: Math.round(geo.fix.accuracy_m ?? 0) }),
      tone: "warn",
    };
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#f3f1ec]">
      {/* The map gets its own area above the button bar, so its attribution and controls never sit on
          top of a button. Inline position: maplibre-gl.css sets .maplibregl-map { position: relative },
          which would override a Tailwind `absolute` class and collapse the map to zero height. */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={containerRef}
          style={{ position: "absolute", inset: 0 }}
          data-testid="map"
          data-map-loaded={loaded ? "1" : "0"}
          data-geo-status={geo.status}
        />
        {banner && (
          <div
            role="status"
            data-testid="banner"
            className={`absolute left-2 right-14 top-2 rounded-md px-3 py-2 text-sm shadow ${banner.tone === "warn" ? "bg-amber-100 text-amber-900" : "bg-white/95 text-gray-800"}`}
          >
            {banner.text}
            {pin && (
              <button
                type="button"
                className="ml-3 underline"
                onClick={() => setPin(null)}
              >
                {t("clear_pin")}
              </button>
            )}
          </div>
        )}
        {stale && (
          <div role="status" data-testid="feed-stale" className="absolute bottom-7 left-2 rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">
            Reports could not be refreshed. Markers show the last list received.
          </div>
        )}
        {buildDate && (
          <div
            data-testid="map-built"
            className="absolute bottom-1 left-2 rounded bg-white/80 px-1.5 text-[11px] text-gray-700"
          >
            {t("map_built", { date: buildDate })}
          </div>
        )}
      </div>
      {current && (
        <div className="max-h-[55dvh] shrink-0 overflow-y-auto bg-white shadow-[0_-2px_8px_rgba(0,0,0,0.15)]" data-testid="map-detail">
          <IncidentDetail incident={current} onClose={() => setSelected(null)} />
        </div>
      )}
      <nav
        data-testid="bottom-bar"
        className="grid shrink-0 grid-cols-2 gap-2 bg-white p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-2px_8px_rgba(0,0,0,0.15)]"
      >
        <Link
          href="/report"
          className="rounded-lg bg-blue-700 py-4 text-center text-lg font-semibold text-white active:bg-blue-800"
          data-testid="btn-report"
        >
          {t("nav_report")}
        </Link>
        <Link
          href="/incidents"
          className="rounded-lg bg-gray-800 py-4 text-center text-lg font-semibold text-white active:bg-gray-900"
          data-testid="btn-incidents"
        >
          {t("nav_incidents")}
        </Link>
      </nav>
      <style jsx global>{`
        .qs-pin {
          width: 22px;
          height: 22px;
          border-radius: 50% 50% 50% 0;
          background: #b91c1c;
          border: 2px solid #fff;
          transform: rotate(-45deg);
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
        }
      `}</style>
    </div>
  );
}
