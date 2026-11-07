"""S9a (Plan v10): per-cell facts for the flood baseline, from the area's committed OSM extract.

Usage: cell-features.py <all.geojsonseq> <data/areas/<id>.json> <data/areas/<id>.cells.geojson> <out.json>

For every 250 m cell of `npm run grid:export` (the same ids as src/lib/grid.ts):
  river_m    metres from the cell centre to the nearest river water (riverbank/river area, or a waterway=river line);
             null when the extract has no river at all
  buildings  OSM building outlines whose centre lies in the cell (a count of mapped things, never people)
  road_m     metres of OSM highway inside the cell
Distances are measured in UTM zone 46N (EPSG:32646), which covers Dhaka.
"""
import json
import sys

import numpy as np
import shapely
from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

seq_path, area_path, cells_path, out_path = sys.argv[1:5]
area = json.load(open(area_path))
cells = json.load(open(cells_path))
_t = Transformer.from_crs("EPSG:4326", "EPSG:32646", always_xy=True)


def to_m(geom):
    return shapely.transform(geom, lambda xy: np.column_stack(_t.transform(xy[:, 0], xy[:, 1])))


def is_river(p):
    if p.get("waterway") in ("riverbank", "river"):
        return True
    return p.get("natural") == "water" and p.get("water") == "river"


rivers, buildings, roads = [], [], []
for line in open(seq_path):
    line = line.strip().lstrip("\x1e")
    if not line:
        continue
    f = json.loads(line)
    p, g = f.get("properties") or {}, f.get("geometry")
    if not g:
        continue
    try:
        geom = to_m(shape(g))
    except Exception:
        continue
    if is_river(p) and g["type"] in ("Polygon", "MultiPolygon", "LineString", "MultiLineString"):
        rivers.append(geom)
    elif p.get("building") and g["type"] in ("Polygon", "MultiPolygon"):
        buildings.append(geom.centroid)
    elif p.get("highway") and g["type"] in ("LineString", "MultiLineString"):
        roads.append(geom)

river = unary_union(rivers) if rivers else None
btree = STRtree(buildings) if buildings else None
rtree = STRtree(roads) if roads else None

out = {}
for c in cells["features"]:
    cid = c["properties"]["id"]
    cell = to_m(shape(c["geometry"]))
    centre = to_m(shape({"type": "Point", "coordinates": [c["properties"]["centre_lon"], c["properties"]["centre_lat"]]}))
    n = 0
    if btree is not None:
        n = sum(1 for i in btree.query(cell) if cell.contains(buildings[i]))
    road = 0.0
    if rtree is not None:
        road = sum(roads[i].intersection(cell).length for i in rtree.query(cell))
    out[cid] = {
        "river_m": None if river is None else round(centre.distance(river)),
        "buildings": n,
        "road_m": round(road),
    }

doc = {
    "area": area["id"],
    "from": "OpenStreetMap extract data/areas/%s.osm.pbf (%s)" % (area["id"], area.get("osm_extract_timestamp")),
    "made_by": "data/cell-features.py (npm run area)",
    "cells": out,
}
json.dump(doc, open(out_path, "w"), indent=1)
open(out_path, "a").write("\n")
with_river = sum(1 for v in out.values() if v["river_m"] is not None)
print(f"cell-features: {len(out)} cells, {sum(v['buildings'] for v in out.values())} buildings, river distance in {with_river}")
