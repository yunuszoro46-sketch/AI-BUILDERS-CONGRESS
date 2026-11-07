#!/usr/bin/env bash
# Build one area's offline map pack and street graph from OpenStreetMap (S8a: any area).
#
#   npm run area -- <id>                      rebuild from the committed data/areas/<id>.osm.pbf
#   npm run area -- <id> --fetch              first fetch the area's box from the Overpass API
#   npm run area -- <id> path/to/country.osm.pbf   cut the box out of a country extract
#
# Input: data/areas/<id>.json (id, name, bbox). The extract it cuts is committed as data/areas/<id>.osm.pbf, so a
# rebuild needs no internet.
# Outputs, in public/map/areas/<id>/: area.pmtiles, build.json, graph.json, landmarks.json (S8); in data/areas/:
# <id>.cells.geojson and <id>.cell-features.json (S9a flood baseline); <id>.dem.tif, <id>.flood-extent.geojson and
# public/map/areas/<id>/buildings.geojson (M2).
# Tools: osmium-tool, tippecanoe, pmtiles, curl (only with --fetch), and the .venv with osmnx (data/requirements.txt).
set -euo pipefail
cd "$(dirname "$0")/.."

ID="${1:-}"
[ -n "$ID" ] || { echo "usage: npm run area -- <id> [--fetch | country.osm.pbf]" >&2; exit 2; }
AREA="data/areas/$ID.json"
PBF="data/areas/$ID.osm.pbf"
OUT="public/map/areas/$ID"
[ -f "$AREA" ] || { echo "build-area: $AREA not found" >&2; exit 2; }

[ -d "$HOME/.local/quakeshield-tools/bin" ] && PATH="$HOME/.local/quakeshield-tools/bin:$PATH"
for t in osmium tippecanoe pmtiles python3; do
  command -v "$t" >/dev/null || { echo "build-area: $t not on PATH (see README, Map build)" >&2; exit 2; }
done
PY=".venv/bin/python"
[ -x "$PY" ] || { echo "build-area: no .venv: python3 -m venv .venv && .venv/bin/pip install -r data/requirements.txt" >&2; exit 2; }

read -r W S E N < <(python3 -c 'import json,sys;b=json.load(open(sys.argv[1]))["bbox"];print(b["west"],b["south"],b["east"],b["north"])' "$AREA")
echo "build-area: $ID bbox west=$W south=$S east=$E north=$N"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

set_timestamp() {
  python3 - "$AREA" "$1" <<'EOF'
import json, sys
p, ts = sys.argv[1], sys.argv[2]
a = json.load(open(p))
a["osm_extract_timestamp"] = ts
json.dump(a, open(p, "w"), indent=2, ensure_ascii=False); open(p, "a").write("\n")
EOF
}

if [ "${2:-}" = "--fetch" ]; then
  echo "build-area: fetching the box from the Overpass API"
  curl -sf -A "QuakeShield map build (data/build-area.sh)" -o "$TMP/fetched.osm" "https://overpass-api.de/api/map?bbox=$W,$S,$E,$N" \
    || { echo "build-area: the Overpass download failed (the service may be busy); nothing changed, try again in a minute" >&2; exit 3; }
  # S8: a river's area (e.g. the Buriganga) is one relation far larger than the box; fetch the water areas that cross
  # the box whole, so the map can fill the river. The "smart" cut keeps such a relation complete; tippecanoe clips it.
  Q="[out:xml][timeout:90];(way[\"natural\"=\"water\"][\"water\"=\"river\"]($S,$W,$N,$E);relation[\"natural\"=\"water\"][\"water\"=\"river\"]($S,$W,$N,$E);way[\"waterway\"=\"riverbank\"]($S,$W,$N,$E);relation[\"waterway\"=\"riverbank\"]($S,$W,$N,$E););(._;>;);out meta;"
  curl -sf -A "QuakeShield map build (data/build-area.sh)" --data-urlencode "data=$Q" -o "$TMP/water.osm" "https://overpass-api.de/api/interpreter" \
    || { echo "build-area: the Overpass download of the river areas failed; nothing changed, try again in a minute" >&2; exit 3; }
  osmium sort "$TMP/fetched.osm" -o "$TMP/a.osm.pbf" --overwrite
  osmium sort "$TMP/water.osm" -o "$TMP/b.osm.pbf" --overwrite
  osmium merge "$TMP/a.osm.pbf" "$TMP/b.osm.pbf" -o "$TMP/merged.osm.pbf" --overwrite
  osmium extract --overwrite -b "$W,$S,$E,$N" -s smart "$TMP/merged.osm.pbf" -o "$PBF"
  set_timestamp "$(python3 -c 'import re,sys;print(re.search(r"osm_base=\"([^\"]+)\"",open(sys.argv[1]).read(4096)).group(1))' "$TMP/fetched.osm")"
elif [ -n "${2:-}" ]; then
  echo "build-area: cutting the box out of $2"
  osmium extract --overwrite -b "$W,$S,$E,$N" -s smart "$2" -o "$PBF"
  set_timestamp "$(osmium fileinfo -e -g data.timestamp.last "$2")"
fi
[ -f "$PBF" ] || { echo "build-area: $PBF missing; pass --fetch or a country extract" >&2; exit 2; }

mkdir -p "$OUT"

# Map pack.
osmium export -f geojsonseq -x print_record_separator=false --geometry-types=point,linestring,polygon \
  "$PBF" -o "$TMP/all.geojsonseq" --overwrite
python3 data/osm-to-geojson.py < "$TMP/all.geojsonseq" > "$TMP/layers.geojsonseq"
python3 data/landmarks.py "$TMP/all.geojsonseq" "$AREA" "$OUT/landmarks.json"
# S9a: the 250 m cells (same ids as grid.ts) and the per-cell facts the flood baseline uses.
npm run -s grid:export -- "$ID"
"$PY" data/cell-features.py "$TMP/all.geojsonseq" "$AREA" "data/areas/$ID.cells.geojson" "data/areas/$ID.cell-features.json"
# M2: HAND flood extents (data/areas/<id>.flood-extent.geojson) and building facts (buildings.geojson) from the
# Copernicus DEM (clipped once to data/areas/<id>.dem.tif) and the extract.
"$PY" data/hand.py "$TMP/all.geojsonseq" "$AREA" "data/areas/$ID.cells.geojson" "$OUT"
tippecanoe --force -o "$OUT/area.pmtiles" \
  -n "QuakeShield $ID" -A "© OpenStreetMap contributors" \
  -Z 13 -z 16 --clip-bounding-box="$W,$S,$E,$N" \
  -q --drop-densest-as-needed --extend-zooms-if-still-dropping --detect-shared-borders \
  "$TMP/layers.geojsonseq"
pmtiles verify "$OUT/area.pmtiles" >/dev/null && echo "build-area: pmtiles verify ok"

python3 - "$AREA" "$OUT" <<'EOF'
import json, datetime, os, sys
a = json.load(open(sys.argv[1])); out = sys.argv[2]
info = {
  "area": a["id"], "name": a["name"], "bbox": a["bbox"],
  "osm_extract_timestamp": a.get("osm_extract_timestamp"),
  "built_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
  "pmtiles_bytes": os.path.getsize(f"{out}/area.pmtiles"),
  "attribution": "© OpenStreetMap contributors (ODbL)",
}
json.dump(info, open(f"{out}/build.json", "w"), indent=2); open(f"{out}/build.json", "a").write("\n")
print(f"build-area: map pack {info['pmtiles_bytes']/1e6:.2f} MB, OSM data {info['osm_extract_timestamp']}")
EOF

# Street graph (the same extract).
osmium tags-filter "$PBF" w/highway -o "$TMP/highways.osm.pbf" --overwrite
osmium cat "$TMP/highways.osm.pbf" -o "$TMP/highways.osm" --overwrite
"$PY" data/graph.py "$TMP/highways.osm" "$AREA" "$OUT/build.json" "$OUT/graph.json"
echo "build-area: done -> $OUT"
