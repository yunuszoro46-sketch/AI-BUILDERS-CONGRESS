#!/usr/bin/env bash
# npm run graph: rebuild public/graph.json from data/ward.osm.pbf (the same extract as the map pack).
# Needs osmium (see data/build-map.sh) and the .venv with osmnx (data/requirements.txt).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/quakeshield-tools/bin:$PATH"
PY=".venv/bin/python"
[ -x "$PY" ] || { echo "no .venv: python3 -m venv .venv && .venv/bin/pip install -r data/requirements.txt" >&2; exit 1; }
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
osmium tags-filter data/ward.osm.pbf w/highway -o "$TMP/highways.osm.pbf" --overwrite
osmium cat "$TMP/highways.osm.pbf" -o "$TMP/highways.osm" --overwrite
"$PY" data/graph.py "$TMP/highways.osm" public/graph.json
