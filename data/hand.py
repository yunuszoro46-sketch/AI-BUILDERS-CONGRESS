"""M2 (spec F1-M2 items 6, 7, 9, 13): elevation, HAND flood extents and building facts for one area.

Usage: hand.py <all.geojsonseq> <data/areas/<id>.json> <data/areas/<id>.cells.geojson> <out-dir public/map/areas/<id>>

Elevation: Copernicus DEM GLO-30 (30 m), read from the public cloud-optimised GeoTIFFs on AWS
(s3://copernicus-dem-30m, no account; https://copernicus-dem-30m.s3.amazonaws.com/readme.html), for the area's box plus
a BUFFER_M margin so water can drain across the box edge. The clip is kept as data/areas/<id>.dem.tif, so a rebuild
needs no internet. Licence: Copernicus DEM, free for the public (see docs/DECISIONS.md).

HAND ("height above nearest drainage", Renno et al. 2008, Remote Sensing of Environment 112: 3469-3481): for each 30 m
cell, how far it sits above the channel it drains to. Computed with pysheds 0.5 (fill pits, fill depressions, resolve
flats, D8 flow directions, Grid.compute_hand). Channels: OSM waterways (river, canal, stream, drain) and river areas in
the extract, plus every cell draining more than CHANNEL_KM2 (the extract covers only the box; the margin needs channels
too). "Likely flooded" at water level L m above the channel = HAND <= L.

Outputs:
  data/areas/<id>.flood-extent.geojson  (also served as <out-dir>/flood-extent.geojson) one (multi)polygon per level 0.5, 1, 2, 3 m, clipped to the box, with counts of
                                        mapped things inside: buildings, hospitals, km of road (invariant 12)
  <out-dir>/buildings.geojson           every OSM building in the box: id, cell (grid.ts id), levels (building:levels or
                                        null), ground_m (mean DEM under its outline), hand_m (HAND at its centre), low (ground in the
                                        lowest quarter of the area's buildings)
Approximate: 30 m elevation; drains and embankments are not modelled. Never a depth per building.
"""
import json
import math
import os
import sys

import numpy as np
import rasterio
import shapely
from pyproj import Transformer
from pysheds.grid import Grid
from pysheds.sview import Raster
from rasterio import features
from rasterio.merge import merge
from rasterio.windows import from_bounds
from shapely.geometry import box, mapping, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

# shortcut: pysheds 0.5 calls np.in1d, removed in numpy 2.4; np.isin is the same for flat arrays. Drop when pysheds updates.
if not hasattr(np, "in1d"):
    np.in1d = np.isin

LEVELS = [0.5, 1, 2, 3]
BUFFER_M = 1500
CHANNEL_KM2 = 1.0
DEM_URL = "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_{ns}{lat:02d}_00_{ew}{lon:03d}_00_DEM/Copernicus_DSM_COG_10_{ns}{lat:02d}_00_{ew}{lon:03d}_00_DEM.tif"

seq_path, area_path, cells_path, out_dir = sys.argv[1:5]
area = json.load(open(area_path))
aid = area["id"]
b = area["bbox"]
area_box = box(b["west"], b["south"], b["east"], b["north"])
dlat = BUFFER_M / 111_000
dlon = BUFFER_M / (111_000 * math.cos(math.radians((b["south"] + b["north"]) / 2)))
W, S, E, N = b["west"] - dlon, b["south"] - dlat, b["east"] + dlon, b["north"] + dlat
dem_path = f"data/areas/{aid}.dem.tif"

# ---- elevation ------------------------------------------------------------------------------------------------------
if not os.path.exists(dem_path):
    srcs = []
    for lat in range(math.floor(S), math.floor(N) + 1):
        for lon in range(math.floor(W), math.floor(E) + 1):
            url = DEM_URL.format(ns="N" if lat >= 0 else "S", lat=abs(lat), ew="E" if lon >= 0 else "W", lon=abs(lon))
            srcs.append(rasterio.open("/vsicurl/" + url))
    arr, transform = merge(srcs, bounds=(W, S, E, N))
    profile = srcs[0].profile.copy()
    profile = {k: v for k, v in profile.items() if k not in ("blockxsize", "blockysize", "tiled", "interleave")}
    profile.update(driver="GTiff", height=arr.shape[1], width=arr.shape[2], transform=transform, count=1, compress="deflate")
    with rasterio.open(dem_path, "w", **profile) as dst:
        dst.write(arr[0], 1)
    for s in srcs:
        s.close()
    print(f"hand: DEM clipped from Copernicus GLO-30 -> {dem_path} ({arr.shape[2]} x {arr.shape[1]} px)")

with rasterio.open(dem_path) as d:
    dem_arr = d.read(1).astype("float64")
    dem_transform = d.transform
    dem_crs = d.crs

# ---- OSM: channels, buildings, hospitals, roads --------------------------------------------------------------------
channels, buildings, hospitals, roads = [], [], [], []
for line in open(seq_path):
    line = line.strip().lstrip("\x1e")
    if not line:
        continue
    f = json.loads(line)
    p, g = f.get("properties") or {}, f.get("geometry")
    if not g:
        continue
    try:
        geom = shape(g)
    except Exception:
        continue
    t = g["type"]
    if (p.get("waterway") in ("river", "canal", "stream", "drain", "riverbank") or (p.get("natural") == "water" and p.get("water") in ("river", "canal"))) and t != "Point":
        channels.append(geom)
    if p.get("building") and t in ("Polygon", "MultiPolygon"):
        buildings.append((f.get("id") or p.get("@id") or len(buildings), p, geom))
    if p.get("amenity") == "hospital" or p.get("healthcare") == "hospital":
        hospitals.append(geom.centroid)
    if p.get("highway") and t in ("LineString", "MultiLineString"):
        roads.append(geom)

# ---- HAND -----------------------------------------------------------------------------------------------------------
grid = Grid.from_raster(dem_path)
dem = grid.read_raster(dem_path)
dirmap = (64, 128, 1, 2, 4, 8, 16, 32)
inflated = grid.resolve_flats(grid.fill_depressions(grid.fill_pits(dem)))
fdir = grid.flowdir(inflated, dirmap=dirmap)
acc = grid.accumulation(fdir, dirmap=dirmap)
cell_km2 = abs(dem_transform.a * dem_transform.e) * (111.0 * 111.0 * math.cos(math.radians((S + N) / 2)))
osm_mask = features.rasterize([(mapping(c), 1) for c in channels], out_shape=dem_arr.shape, transform=dem_transform, all_touched=True, dtype="uint8") if channels else np.zeros(dem_arr.shape, "uint8")
mask = (osm_mask > 0) | (np.asarray(acc) * cell_km2 > CHANNEL_KM2)
hand_r = grid.compute_hand(fdir, dem, Raster(mask.astype(bool), viewfinder=dem.viewfinder), dirmap=dirmap)
hand = np.asarray(hand_r, dtype="float64")
hand[~np.isfinite(hand)] = np.nan
print(f"hand: {int(mask.sum())} channel cells ({int((osm_mask > 0).sum())} from OSM); HAND median {np.nanmedian(hand):.1f} m")

# ---- extents per level, clipped to the box ----------------------------------------------------------------------------
_t = Transformer.from_crs("EPSG:4326", "EPSG:32646", always_xy=True)
to_m = lambda g: shapely.transform(g, lambda xy: np.column_stack(_t.transform(xy[:, 0], xy[:, 1])))
inside = [(bid, p, g) for bid, p, g in buildings if area_box.contains(g.centroid)]
btree = STRtree([g.centroid for _, _, g in inside]) if inside else None
htree = STRtree(hospitals) if hospitals else None
roads_box = [r.intersection(area_box) for r in roads]
roads_box = [r for r in roads_box if not r.is_empty]
rtree = STRtree(roads_box) if roads_box else None

ext_features = []
for L in LEVELS:
    wet = np.where(np.isfinite(hand) & (hand <= L), 1, 0).astype("uint8")
    polys = [shape(geom) for geom, v in features.shapes(wet, mask=wet > 0, transform=dem_transform) if v == 1]
    ext = unary_union(polys).intersection(area_box) if polys else shapely.Polygon()
    ext = ext.simplify(0.00005, preserve_topology=True)
    nb = sum(1 for i in btree.query(ext, predicate="contains")) if btree is not None and not ext.is_empty else 0
    nh = sum(1 for i in htree.query(ext, predicate="contains")) if htree is not None and not ext.is_empty else 0
    km = sum(to_m(roads_box[i].intersection(ext)).length for i in rtree.query(ext)) / 1000 if rtree is not None and not ext.is_empty else 0.0
    ext_features.append({"type": "Feature", "properties": {"level_m": L, "buildings": nb, "hospitals": nh, "road_km": round(km, 1)}, "geometry": mapping(shapely.set_precision(ext, 0.000001)) if not ext.is_empty else None})
    print(f"hand: level {L} m: {nb} buildings, {nh} hospitals, {km:.1f} km of road in the likely extent")

ext_doc = {
    "type": "FeatureCollection", "area": aid,
    "label": "Approximate flood extent (HAND, 30 m elevation). Drains and embankments are not modelled.",
    "method": f"HAND (Renno et al. 2008) with pysheds 0.5 on Copernicus DEM GLO-30; channels: OSM waterways plus cells draining over {CHANNEL_KM2} km2; likely flooded at level L = HAND <= L m",
    "sources": ["Copernicus DEM GLO-30 (s3://copernicus-dem-30m)", f"OpenStreetMap extract data/areas/{aid}.osm.pbf ({area.get('osm_extract_timestamp')})"],
    "made_by": "data/hand.py (npm run area)",
    "features": ext_features,
}
ext_text = json.dumps(ext_doc, separators=(",", ":")) + "\n"
open(f"data/areas/{aid}.flood-extent.geojson", "w").write(ext_text)
os.makedirs(out_dir, exist_ok=True)
open(os.path.join(out_dir, "flood-extent.geojson"), "w").write(ext_text)  # the same file, served to the map

# ---- buildings --------------------------------------------------------------------------------------------------------
inv = ~dem_transform
def sample(arr, lon, lat):
    c, r = inv * (lon, lat)
    r, c = int(r), int(c)
    if 0 <= r < arr.shape[0] and 0 <= c < arr.shape[1] and np.isfinite(arr[r, c]):
        return float(arr[r, c])
    return None

def mean_ground(g):
    """Spec item 9: the building's mean ground height: the mean of the distinct 30 m DEM cells under its centre and the
    corners of its outline (buildings are mostly smaller than one cell)."""
    pts = [g.centroid.coords[0]] + [xy for poly in getattr(g, "geoms", [g]) for xy in poly.exterior.coords]
    seen = {}
    for x, y in pts:
        cc, rr = inv * (x, y)
        key = (int(rr), int(cc))
        if key not in seen:
            seen[key] = sample(dem_arr, x, y)
    vals = [v for v in seen.values() if v is not None]
    return sum(vals) / len(vals) if vals else None

cells = json.load(open(cells_path))["features"]
ctree = STRtree([shape(c["geometry"]) for c in cells])
def levels_of(p):
    try:
        v = float(str(p.get("building:levels", "")).split(";")[0])
        return v if 0 < v < 100 else None
    except ValueError:
        return None

rows = []
for bid, p, g in inside:
    c = g.centroid
    hit = [i for i in ctree.query(c) if shape(cells[i]["geometry"]).covers(c)]
    rows.append({"id": str(bid), "cell": cells[hit[0]]["properties"]["id"] if hit else None, "levels": levels_of(p),
                 "ground_m": mean_ground(g), "hand_m": sample(hand, c.x, c.y), "geom": g})
grounds = sorted(r["ground_m"] for r in rows if r["ground_m"] is not None)
q1 = grounds[max(0, math.ceil(0.25 * len(grounds)) - 1)] if grounds else None
feats = []
for r in rows:
    g = shapely.set_precision(r["geom"].simplify(0.00001, preserve_topology=True), 0.000001)
    feats.append({"type": "Feature", "properties": {
        "id": r["id"], "cell": r["cell"], "levels": r["levels"],
        "ground_m": None if r["ground_m"] is None else round(r["ground_m"], 1),
        "hand_m": None if r["hand_m"] is None else round(r["hand_m"], 1),
        "low": q1 is not None and r["ground_m"] is not None and r["ground_m"] <= q1,
    }, "geometry": mapping(g)})
os.makedirs(out_dir, exist_ok=True)
bdoc = {"type": "FeatureCollection", "area": aid, "low_quarter_ground_m": None if q1 is None else round(q1, 1),
        "note": "Mapped buildings (OSM), never people. ground_m is the mean of the 30 m DEM cells under the outline; hand_m is sampled at its centre.",
        "features": feats}
open(os.path.join(out_dir, "buildings.geojson"), "w").write(json.dumps(bdoc, separators=(",", ":")) + "\n")
print(f"hand: {len(feats)} buildings; lowest quarter at or below {q1:.1f} m" if q1 is not None else "hand: no buildings")
