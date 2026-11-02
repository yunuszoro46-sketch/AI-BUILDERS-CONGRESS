#!/usr/bin/env bash
# Build the offline map pack for the demo ward from OpenStreetMap.
#
#   data/build-map.sh [path/to/bangladesh-latest.osm.pbf]
#
# With an argument: cut the ward bbox out of that country extract into data/ward.osm.pbf (committed,
# small) and record the extract's timestamp. Without: rebuild from the committed data/ward.osm.pbf.
#
# Outputs: public/map/ward.pmtiles, public/map/build.json, public/facilities.json.
# Tools: osmium-tool, tippecanoe, pmtiles (see README "Map build"). Python 3 standard library only.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -d "$HOME/.local/quakeshield-tools/bin" ] && PATH="$HOME/.local/quakeshield-tools/bin:$PATH"
for t in osmium tippecanoe pmtiles python3; do
  command -v "$t" >/dev/null || { echo "build-map: $t not on PATH (see README, Map build)" >&2; exit 2; }
done

WARD=data/ward.json
read -r NAME W S E N < <(python3 -c 'import json;w=json.load(open("data/ward.json"));b=w["bbox"];print(w["id"],b["west"],b["south"],b["east"],b["north"])')
echo "build-map: ward $NAME bbox west=$W south=$S east=$E north=$N"

if [ "${1:-}" != "" ]; then
  echo "build-map: extracting bbox from $1"
  osmium extract --overwrite -b "$W,$S,$E,$N" -s complete_ways "$1" -o data/ward.osm.pbf
  TS=$(osmium fileinfo -e -g data.timestamp.last "$1")
  python3 - "$TS" <<'EOF'
import json, sys
w = json.load(open("data/ward.json"))
w["osm_extract_timestamp"] = sys.argv[1]
json.dump(w, open("data/ward.json", "w"), indent=2, ensure_ascii=False); open("data/ward.json", "a").write("\n")
EOF
fi
[ -f data/ward.osm.pbf ] || { echo "build-map: data/ward.osm.pbf missing; pass a country extract" >&2; exit 2; }

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
osmium export -f geojsonseq -x print_record_separator=false --geometry-types=point,linestring,polygon \
  data/ward.osm.pbf -o "$TMP/all.geojsonseq" --overwrite
python3 data/osm-to-geojson.py < "$TMP/all.geojsonseq" > "$TMP/layers.geojsonseq"

mkdir -p public/map
tippecanoe --force -o public/map/ward.pmtiles \
  -n "QuakeShield $NAME" -A "© OpenStreetMap contributors" \
  -Z 13 -z 16 --clip-bounding-box="$W,$S,$E,$N" \
  --drop-densest-as-needed --extend-zooms-if-still-dropping --detect-shared-borders \
  "$TMP/layers.geojsonseq" 2>&1 | grep -vE "^\s*$" | tail -3

pmtiles verify public/map/ward.pmtiles >/dev/null && echo "build-map: pmtiles verify ok"
pmtiles show public/map/ward.pmtiles | grep -E "tile type|min zoom|max zoom|bounds|addressed tiles" | sed 's/^/build-map:   /'

python3 - <<'EOF'
import json, datetime, os
w = json.load(open("data/ward.json"))
info = {
  "ward": w["id"], "name": w["name"], "bbox": w["bbox"],
  "osm_extract_timestamp": w.get("osm_extract_timestamp"),
  "built_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
  "pmtiles_bytes": os.path.getsize("public/map/ward.pmtiles"),
  "attribution": "© OpenStreetMap contributors (ODbL)",
}
json.dump(info, open("public/map/build.json", "w"), indent=2); open("public/map/build.json", "a").write("\n")
print(f"build-map: pack {info['pmtiles_bytes']/1e6:.2f} MB, OSM data {info['osm_extract_timestamp']}, built {info['built_at']}")
EOF
cp data/facilities.json public/facilities.json
echo "build-map: done"
