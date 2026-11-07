#!/usr/bin/env python3
"""Turn `osmium export` GeoJSONSeq into the six tile layers, with English-only labels.

stdin:  one GeoJSON Feature per line (osmium export -f geojsonseq), properties = OSM tags
stdout: one Feature per line with a `tippecanoe` member {layer} and a small property set

Per-feature `minzoom` is deliberately NOT emitted: with tippecanoe 2.49 a `tippecanoe.minzoom` member
collapses every layer to one feature per tile (found 3 Nov 2026, see docs/test-log.md). Layers that
should hide at low zoom (buildings) do so in public/map/style.json instead; the whole ward at every
zoom is about 300 KB, so there is nothing to save.

Rules (plan section 5, B5): tiles carry only English or ASCII names in `label`. Bangla names go
in HTML markers and list rows from facilities.json, never in tiles. Standard library only.
"""
import json
import sys

ROAD_CLASS = {
    "motorway": "major", "trunk": "major", "primary": "major", "motorway_link": "major", "trunk_link": "major", "primary_link": "major",
    "secondary": "medium", "tertiary": "medium", "secondary_link": "medium", "tertiary_link": "medium",
    "residential": "minor", "unclassified": "minor", "service": "minor", "living_street": "minor", "road": "minor",
    "footway": "path", "path": "path", "steps": "path", "pedestrian": "path", "cycleway": "path", "track": "path",
}
GREEN_LEISURE = {"park", "playground", "pitch", "garden", "recreation_ground", "sports_centre", "stadium"}
GREEN_LANDUSE = {"grass", "recreation_ground", "cemetery", "village_green", "meadow", "greenfield"}
POI_AMENITY = {"hospital", "clinic", "police", "fire_station", "school", "college", "university", "place_of_worship"}
PLACE = {"neighbourhood", "suburb", "quarter", "locality", "hamlet", "village", "town"}


def label(tags):
    """English-only, ASCII-only: the glyph pack ships only the 0-255 Latin ranges."""
    for key in ("name:en", "name"):
        v = tags.get(key)
        if v and v.isascii():
            return v
    return None


def centroid(geom):
    coords = geom["coordinates"]
    ring = coords[0] if geom["type"] == "Polygon" else coords[0][0]
    xs = [c[0] for c in ring]
    ys = [c[1] for c in ring]
    return [sum(xs) / len(xs), sum(ys) / len(ys)]


def classify(feature):
    tags = feature.get("properties") or {}
    geom = feature.get("geometry") or {}
    gtype = geom.get("type")
    out = []

    hw = tags.get("highway")
    if hw and gtype == "LineString":
        cls = ROAD_CLASS.get(hw)
        if cls:
            out.append(("roads", {"class": cls, "label": label(tags), "oneway": tags.get("oneway") == "yes"}))

    if tags.get("building") and gtype in ("Polygon", "MultiPolygon"):
        out.append(("buildings", {}))

    if (tags.get("natural") == "water" or tags.get("waterway") == "riverbank" or tags.get("landuse") in ("reservoir", "basin")) and gtype in ("Polygon", "MultiPolygon"):
        out.append(("water", {"label": label(tags)}))
    if tags.get("waterway") in ("river", "canal", "stream", "drain") and gtype == "LineString":
        out.append(("water", {"label": label(tags)}))

    if (tags.get("leisure") in GREEN_LEISURE or tags.get("landuse") in GREEN_LANDUSE) and gtype in ("Polygon", "MultiPolygon"):
        out.append(("green", {"label": label(tags)}))

    am = tags.get("amenity")
    if am in POI_AMENITY:
        if gtype == "Point":
            pt = geom
        elif gtype in ("Polygon", "MultiPolygon"):
            pt = {"type": "Point", "coordinates": centroid(geom)}
        else:
            pt = None
        if pt:
            out.append(("pois", {"class": am, "label": label(tags)}, pt))

    if tags.get("place") in PLACE and gtype == "Point":
        out.append(("places", {"label": label(tags)}))

    return out


def main():
    kept = {}
    for line in sys.stdin:
        line = line.lstrip("\x1e").strip()
        if not line:
            continue
        feature = json.loads(line)
        for item in classify(feature):
            layer, props = item[0], item[1]
            geom = item[2] if len(item) > 2 else feature["geometry"]
            if layer in ("pois", "places") and not props.get("label"):
                continue  # a point with no English label is noise in the tiles
            props = {k: v for k, v in props.items() if v not in (None, False)}
            sys.stdout.write(json.dumps({
                "type": "Feature",
                "tippecanoe": {"layer": layer},
                "properties": props,
                "geometry": geom,
            }, ensure_ascii=False) + "\n")
            kept[layer] = kept.get(layer, 0) + 1
    print("features per layer: " + ", ".join(f"{k} {v}" for k, v in sorted(kept.items())), file=sys.stderr)


if __name__ == "__main__":
    main()
