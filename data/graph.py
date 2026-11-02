"""Build public/graph.json, the walking graph the router uses (T09).

Input: an OSM XML file with only highway ways (data/build-graph.sh makes it from data/ward.osm.pbf,
so the graph is built from the same OpenStreetMap extract as the map pack and needs no internet).
Output: nodes [id, lat, lon]; one undirected edge per street segment with id "min(u,v)-max(u,v)-key",
len_m in metres, and geom only when the segment is not straight.

Usage: python data/graph.py <highways.osm> <out.json>
Needs osmnx 2.x (see data/requirements.txt). osmnx 2.x bbox order is (west, south, east, north).
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import networkx as nx
import osmnx as ox

ROOT = Path(__file__).resolve().parent.parent
# Same exclusions as osmnx's own network_type="walk" filter, applied after reading the file.
EXCLUDED_HIGHWAY = {"motorway", "motorway_link", "proposed", "construction", "abandoned", "platform", "raceway"}


def first(v):
    return v[0] if isinstance(v, list) else v


def walkable(data):
    if first(data.get("highway")) in EXCLUDED_HIGHWAY:
        return False
    if first(data.get("foot")) == "no":
        return False
    if first(data.get("access")) == "private" or first(data.get("service")) == "private":
        return False
    return True


def main(src, out):
    ward = json.loads((ROOT / "data/ward.json").read_text())
    b = ward["bbox"]
    bbox = (b["west"], b["south"], b["east"], b["north"])

    g = ox.graph_from_xml(src, bidirectional=False, simplify=True, retain_all=True)
    g.remove_edges_from([(u, v, k) for u, v, k, d in g.edges(keys=True, data=True) if not walkable(d)])
    g = ox.convert.to_undirected(g)
    g.remove_edges_from(list(nx.selfloop_edges(g)))
    g = ox.truncate.truncate_graph_bbox(g, bbox=bbox, truncate_by_edge=False)
    g.remove_nodes_from(list(nx.isolates(g)))
    biggest = max(nx.connected_components(g), key=len)
    g = g.subgraph(biggest).copy()

    nodes = sorted((int(n), round(d["y"], 6), round(d["x"], 6)) for n, d in g.nodes(data=True))
    edges, seen = [], set()
    for u, v, k, d in g.edges(keys=True, data=True):
        a, c = (int(u), int(v)) if u < v else (int(v), int(u))
        # to_undirected can leave two keys for one pair; renumber so ids are unique and stable.
        key = 0
        while f"{a}-{c}-{key}" in seen:
            key += 1
        eid = f"{a}-{c}-{key}"
        seen.add(eid)
        e = {"id": eid, "u": a, "v": c, "len_m": round(float(d["length"]), 1)}
        geom = d.get("geometry")
        if geom is not None and len(geom.coords) > 2:
            pts = [[round(y, 6), round(x, 6)] for x, y in geom.coords]
            # Store from the smaller node to the larger one.
            n_a = g.nodes[a]
            if abs(pts[0][0] - n_a["y"]) > 1e-5 or abs(pts[0][1] - n_a["x"]) > 1e-5:
                pts.reverse()
            e["geom"] = pts
        edges.append(e)
    edges.sort(key=lambda e: (e["u"], e["v"], e["id"]))

    build = json.loads((ROOT / "public/map/build.json").read_text())
    doc = {
        "version": 1,
        "ward": ward["id"],
        "bbox": b,
        "osm_extract_timestamp": build["osm_extract_timestamp"],
        "built_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "nodes": [list(n) for n in nodes],
        "edges": edges,
    }
    Path(out).write_text(json.dumps(doc, separators=(",", ":")))
    total_km = sum(e["len_m"] for e in edges) / 1000
    print(f"bbox west={b['west']} south={b['south']} east={b['east']} north={b['north']}")
    print(f"nodes={len(nodes)} edges={len(edges)} total_length_km={total_km:.1f} bytes={Path(out).stat().st_size}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
