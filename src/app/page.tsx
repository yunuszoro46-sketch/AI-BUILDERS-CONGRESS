"use client";

import dynamic from "next/dynamic";

// The map needs `window` (MapLibre, WebGL), so it is loaded on the client only. Until it mounts
// the page is a plain background with the same colour as the map, so nothing flashes.
const MapView = dynamic(() => import("./map/MapView"), { ssr: false, loading: () => <div className="h-dvh w-full bg-[#f3f1ec]" /> });

export default function Home() {
  return <MapView lang="bn" />;
}
