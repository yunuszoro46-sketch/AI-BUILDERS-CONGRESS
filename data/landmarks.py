"""Write an area's landmark list, public/map/areas/<id>/landmarks.json (S8 part 2, item 9).

Input: the area's OSM export as GeoJSON sequence (data/build-area.sh makes it) and data/areas/<id>.json.
Output: [{name, name_bn, lat, lon, kind}] with kind "place" (each name in the area file's "landmarks") or "ghat" (every
named ferry terminal, or feature named "... Ghat" that is not a shop or amenity, in the box). English name from name:en,
else name. Bangla only from OSM: name:bn, or `name` when it is written in Bangla script; otherwise null. Nothing is
invented.

Usage: python3 data/landmarks.py <all.geojsonseq> <area.json> <out.json>
Python 3 standard library only.
"""
import json
import re
import sys

BANGLA = re.compile("[ঀ-৿]")


def centre(geom):
    t, c = geom["type"], geom["coordinates"]
    if t == "Point":
        return c[1], c[0]
    if t == "LineString":
        pts = c
    elif t == "Polygon":
        pts = c[0]
    elif t == "MultiPolygon":
        pts = max((poly[0] for poly in c), key=len)
    else:
        return None
    return sum(p[1] for p in pts) / len(pts), sum(p[0] for p in pts) / len(pts)


# A ghat: a ferry terminal, or a feature whose name ends in "Ghat" and is not a shop, mosque, clinic or other amenity.
def is_ghat(p, en):
    if p.get("amenity") == "ferry_terminal":
        return True
    return bool(re.search(r"\bghat$", en.strip(), re.I)) and not any(p.get(k) for k in ("amenity", "shop", "office", "highway", "healthcare"))


def names(p):
    en = p.get("name:en") or (p.get("name") if p.get("name") and not BANGLA.search(p["name"]) else None)
    bn = p.get("name:bn") or (p.get("name") if p.get("name") and BANGLA.search(p["name"]) else None)
    return en, bn


def main(src, area_file, out):
    area = json.load(open(area_file))
    b = area["bbox"]
    wanted = area.get("landmarks", [])
    inside = lambda lat, lon: b["south"] <= lat <= b["north"] and b["west"] <= lon <= b["east"]
    rank = {"MultiPolygon": 0, "Polygon": 0, "Point": 1, "LineString": 2}  # an area's shape beats a point, a point a line
    places, ghats = {}, {}
    for line in open(src, encoding="utf-8"):
        f = json.loads(line)
        p = f.get("properties", {})
        en, bn = names(p)
        if not en:
            continue
        c = centre(f["geometry"])
        if not c or not inside(*c):
            continue
        item = {"name": en, "name_bn": bn, "lat": round(c[0], 6), "lon": round(c[1], 6)}
        r = rank.get(f["geometry"]["type"], 3)
        if en in wanted and (en not in places or r < places[en][0]):
            places[en] = (r, {**item, "kind": "place"})
        elif en not in wanted and is_ghat(p, en):
            if en not in ghats or r < ghats[en][0]:
                ghats[en] = (r, {**item, "kind": "ghat"})
    missing = [n for n in wanted if n not in places]
    if missing:
        sys.exit(f"landmarks: not found in OSM inside the box: {', '.join(missing)}")
    result = [places[n][1] for n in wanted] + [g for _, g in sorted(ghats.values(), key=lambda x: x[1]["name"])]
    json.dump(result, open(out, "w"), ensure_ascii=False, indent=1)
    print(f"landmarks: {len(places)} places, {len(ghats)} ghats")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:4])
