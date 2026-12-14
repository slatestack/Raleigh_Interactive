"""Turn raw Overpass JSON into small, game-ready files in data/processed.

Inputs:   data/raw/osm_ncstate.json  (fetch_osm.py)
          data/processed/heightmap_hero.json + .png (fetch_lidar.py, optional)
          Tools/pipeline/landmarks.json
Outputs (all coordinates are local ENU metres around the Belltower origin,
x = east, y = north, z = up; see geo.py):
          roads.geojson      road, path, rail centerlines
          buildings.geojson  footprints with height_m / min_height_m
          areas.geojson      plazas, lawns, water, parking, pitches
          props.geojson      trees, benches, lamps, bus stops, bins, bike racks
          bus_routes.geojson Wolfline and GoRaleigh routes
          pois.json          landmark registry resolved against OSM
          minimap.json       compact 2D layers for the in-game minimap
          manifest.json      counts, origin and the landmark resolution report

Usage:
    python build_geojson.py [--osm data/raw/osm_ncstate.json] [--out data/processed]
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
import time
from dataclasses import dataclass, field
from heapq import heappop, heappush
from pathlib import Path
from typing import Any, Callable, Optional

import config
import geo

ROAD_CLASSES = {
    "motorway": "road", "trunk": "road", "primary": "road", "secondary": "road",
    "tertiary": "road", "unclassified": "road", "residential": "road", "service": "road",
    "motorway_link": "road", "trunk_link": "road", "primary_link": "road",
    "secondary_link": "road", "tertiary_link": "road", "living_street": "road",
    "footway": "path", "pedestrian": "path", "path": "path", "cycleway": "path",
    "steps": "path", "track": "path", "corridor": "path", "bridleway": "path",
}
# Default carriageway / path widths in metres when OSM has no width tag.
DEFAULT_WIDTH_M = {
    "motorway": 14.0, "trunk": 12.0, "primary": 11.0, "secondary": 9.5, "tertiary": 8.0,
    "unclassified": 6.5, "residential": 6.5, "service": 4.5, "living_street": 5.0,
    "footway": 2.5, "pedestrian": 5.0, "path": 2.0, "cycleway": 2.5, "steps": 2.5,
    "track": 3.0, "corridor": 2.5, "bridleway": 2.0,
}
LEVEL_HEIGHT_M = 3.5
DEFAULT_BUILDING_HEIGHT_M = 8.0
# Ways whose OSM highway is one of these are good places to stand.
WALKABLE_FOR_SPAWN = {"footway", "pedestrian", "path", "cycleway", "service", "residential",
                      "living_street", "unclassified", "tertiary"}
AREA_TAGS = {
    "leisure": {"park", "pitch", "garden", "track", "stadium", "sports_centre", "playground", "common"},
    "landuse": {"grass", "forest", "meadow", "recreation_ground", "village_green", "construction"},
    "natural": {"water", "wood", "scrub", "grassland", "wetland"},
    "amenity": {"parking", "university", "fountain"},
    "highway": {"pedestrian", "footway"},
    "place": {"square"},
    "man_made": {"bridge"},
}
PROP_RULES: list[tuple[str, Callable[[dict], bool]]] = [
    ("tree", lambda t: t.get("natural") == "tree"),
    ("bench", lambda t: t.get("amenity") == "bench"),
    ("bike_rack", lambda t: t.get("amenity") == "bicycle_parking"),
    ("bin", lambda t: t.get("amenity") == "waste_basket"),
    ("drinking_water", lambda t: t.get("amenity") == "drinking_water"),
    ("fountain", lambda t: t.get("amenity") == "fountain"),
    ("lamp", lambda t: t.get("highway") == "street_lamp"),
    ("bus_stop", lambda t: t.get("highway") == "bus_stop" or t.get("public_transport") == "platform"),
    ("crossing", lambda t: t.get("highway") == "crossing"),
    ("traffic_signals", lambda t: t.get("highway") == "traffic_signals"),
    ("clock", lambda t: t.get("amenity") == "clock"),
]
WATER_POLY_SNAP = {"water"}


def r2(v: float) -> float:
    return round(v, 2)


def parse_length_m(value: Optional[str]) -> Optional[float]:
    """Parse OSM length tags: '12', '12 m', '12.5m', "40'", "40 ft", "12'6\"", '3;4'."""
    if not value:
        return None
    v = value.strip().lower().split(";")[0].replace(",", ".")
    m = re.match(r"^(\d+(?:\.\d+)?)\s*'\s*(?:(\d+(?:\.\d+)?)\s*\")?$", v)
    if m:
        return float(m.group(1)) * 0.3048 + (float(m.group(2)) * 0.0254 if m.group(2) else 0.0)
    m = re.match(r"^(-?\d+(?:\.\d+)?)\s*(m|meters?|metres?|ft|feet)?$", v)
    if not m:
        return None
    num = float(m.group(1))
    if m.group(2) in ("ft", "feet"):
        num *= 0.3048
    return num


def parse_float(value: Optional[str]) -> Optional[float]:
    if value is None:
        return None
    try:
        return float(str(value).split(";")[0].strip())
    except ValueError:
        return None


def building_heights(tags: dict) -> tuple[float, float, str]:
    """Return (height_m, min_height_m, source) for a building footprint."""
    h = parse_length_m(tags.get("height"))
    src = "height"
    if h is None:
        levels = parse_float(tags.get("building:levels"))
        if levels is not None:
            roof_levels = parse_float(tags.get("roof:levels")) or 0.0
            h = (levels + roof_levels) * LEVEL_HEIGHT_M
            src = "levels"
    if h is None:
        h, src = DEFAULT_BUILDING_HEIGHT_M, "default"
    mh = parse_length_m(tags.get("min_height"))
    if mh is None:
        min_levels = parse_float(tags.get("building:min_level"))
        mh = min_levels * LEVEL_HEIGHT_M if min_levels is not None else 0.0
    return r2(h), r2(mh), src


# ---------------------------------------------------------------------------
# Geometry extraction
# ---------------------------------------------------------------------------
@dataclass
class Ctx:
    frame: geo.LocalFrame
    dem: Any = None  # fetch_lidar.HeightmapSampler or None
    warnings: list = field(default_factory=list)

    def xy(self, lat: float, lon: float) -> tuple[float, float]:
        e, n = self.frame.to_enu_2d(lat, lon)
        return r2(e), r2(n)

    def xyz(self, lat: float, lon: float) -> list:
        e, n = self.xy(lat, lon)
        z = self.dem.sample_enu(e, n) if self.dem is not None else None
        return [e, n, r2(z)] if z is not None else [e, n]


def way_coords(ctx: Ctx, el: dict, with_z: bool = True) -> list:
    pts = el.get("geometry") or []
    f = ctx.xyz if with_z else (lambda la, lo: list(ctx.xy(la, lo)))
    return [f(p["lat"], p["lon"]) for p in pts if p is not None]


def is_closed(el: dict) -> bool:
    nodes = el.get("nodes") or []
    return len(nodes) >= 4 and nodes[0] == nodes[-1]


def relation_rings(ctx: Ctx, rel: dict) -> tuple[list, list]:
    """Assemble outer/inner rings of a multipolygon relation from member ways."""
    outers, inners = [], []
    for role in ("outer", "inner"):
        segs = [
            [ctx.xy(p["lat"], p["lon"]) for p in (m.get("geometry") or []) if p]
            for m in rel.get("members", [])
            if m.get("type") == "way" and m.get("role", "outer") in ((role, "") if role == "outer" else (role,))
        ]
        rings = join_segments([s for s in segs if len(s) >= 2])
        (outers if role == "outer" else inners).extend(rings)
    return outers, inners


def join_segments(segs: list) -> list:
    """Join open way segments end-to-end into closed rings."""
    rings = []
    segs = [list(s) for s in segs]
    while segs:
        cur = segs.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == cur[-1]:
                    cur += s[1:]
                elif s[-1] == cur[-1]:
                    cur += list(reversed(s))[1:]
                elif s[-1] == cur[0]:
                    cur = s[:-1] + cur
                elif s[0] == cur[0]:
                    cur = list(reversed(s))[:-1] + cur
                else:
                    continue
                segs.pop(i)
                changed = True
                break
        if len(cur) >= 4 and cur[0] == cur[-1]:
            rings.append([list(p) for p in cur])
    return rings


def feature(geom_type: str, coords: Any, props: dict) -> dict:
    return {"type": "Feature", "geometry": {"type": geom_type, "coordinates": coords}, "properties": props}


def fc(features: list, frame: geo.LocalFrame, kind: str) -> dict:
    return {
        "type": "FeatureCollection",
        "wolf": {
            "kind": kind,
            "frame": "local_enu",
            "units": "m",
            "axes": "x=east, y=north, z=up (z present only where the lidar heightmap covers)",
            "origin": {"lat": frame.lat0, "lon": frame.lon0, "height_ellipsoid_m": frame.h0},
        },
        "features": features,
    }


# ---------------------------------------------------------------------------
# Layer builders
# ---------------------------------------------------------------------------
def build_layers(osm: dict, ctx: Ctx) -> dict:
    roads, buildings, areas, props, routes = [], [], [], [], []
    for el in osm.get("elements", []):
        tags = el.get("tags") or {}
        t = el.get("type")
        oid = f"{t}/{el.get('id')}"

        if t == "node":
            for kind, rule in PROP_RULES:
                if rule(tags):
                    p = {"osm_id": oid, "kind": kind}
                    for k in ("name", "species", "genus", "leaf_type", "leaf_cycle", "height",
                              "circumference", "diameter_crown", "lamp_type", "light:colour",
                              "route_ref", "operator", "network", "shelter", "bench"):
                        if k in tags:
                            p[k.replace(":", "_")] = tags[k]
                    if kind == "tree":
                        p["height_m"] = parse_length_m(tags.get("height"))
                    props.append(feature("Point", ctx.xyz(el["lat"], el["lon"]), p))
                    break
            continue

        if t == "relation":
            if tags.get("type") == "route" and tags.get("route") == "bus":
                lines = [way_coords(ctx, m, with_z=False) for m in el.get("members", [])
                         if m.get("type") == "way" and m.get("geometry")]
                stops = [ctx.xy(m["lat"], m["lon"]) for m in el.get("members", [])
                         if m.get("type") == "node" and "lat" in m and m.get("role", "").startswith(("stop", "platform"))]
                routes.append(feature("MultiLineString", [l for l in lines if len(l) >= 2], {
                    "osm_id": oid, "name": tags.get("name"), "ref": tags.get("ref"),
                    "network": tags.get("network"), "operator": tags.get("operator"),
                    "stops": [list(s) for s in stops],
                }))
                continue
            if "building" in tags or tags.get("natural") == "water":
                outers, inners = relation_rings(ctx, el)
                for ring in outers:
                    holes = [h for h in inners if geo.point_in_polygon(h[0][0], h[0][1], ring)]
                    if "building" in tags:
                        buildings.append(building_feature(oid, tags, [ring] + holes))
                    else:
                        areas.append(feature("Polygon", [ring] + holes, area_props(oid, tags, "water", ring)))
            continue

        if t != "way" or not el.get("geometry"):
            continue

        if "building" in tags or "building:part" in tags:
            if is_closed(el):
                ring = way_coords(ctx, el, with_z=False)
                buildings.append(building_feature(oid, tags, [ring]))
            continue

        hw = tags.get("highway")
        area_kind = classify_area(tags)
        # Closed highway ways are loops unless tagged area=yes (OSM convention).
        if area_kind and is_closed(el) and (hw is None or tags.get("area") == "yes"):
            ring = way_coords(ctx, el, with_z=False)
            areas.append(feature("Polygon", [ring], area_props(oid, tags, area_kind, ring)))
            continue

        if hw in ROAD_CLASSES:
            coords = way_coords(ctx, el)
            if len(coords) < 2:
                continue
            width = parse_length_m(tags.get("width"))
            lanes = parse_float(tags.get("lanes"))
            if width is None and lanes and ROAD_CLASSES[hw] == "road":
                width = lanes * 3.3
            roads.append(feature("LineString", coords, {
                "osm_id": oid,
                "class": ROAD_CLASSES[hw],
                "highway": hw,
                "name": tags.get("name"),
                "width_m": r2(width if width is not None else DEFAULT_WIDTH_M.get(hw, 3.0)),
                "lanes": lanes,
                "surface": tags.get("surface"),
                "footway": tags.get("footway"),
                "sidewalk": tags.get("sidewalk"),
                "oneway": tags.get("oneway") == "yes",
                "bridge": tags.get("bridge") not in (None, "no"),
                "tunnel": tags.get("tunnel") not in (None, "no"),
                "layer": int(parse_float(tags.get("layer")) or 0),
                "lit": tags.get("lit") == "yes",
                "nodes": el.get("nodes"),
            }))
            continue

        if tags.get("railway") in ("rail", "light_rail", "abandoned", "disused"):
            coords = way_coords(ctx, el)
            if len(coords) >= 2:
                roads.append(feature("LineString", coords, {
                    "osm_id": oid, "class": "rail", "highway": None, "railway": tags["railway"],
                    "name": tags.get("name"), "width_m": 4.0,
                    "bridge": tags.get("bridge") not in (None, "no"),
                    "tunnel": tags.get("tunnel") not in (None, "no"),
                    "layer": int(parse_float(tags.get("layer")) or 0),
                }))
            continue

    return {"roads": roads, "buildings": buildings, "areas": areas, "props": props, "bus_routes": routes}


def classify_area(tags: dict) -> Optional[str]:
    for key, values in AREA_TAGS.items():
        v = tags.get(key)
        if v in values:
            if key == "highway":
                return "plaza" if (tags.get("area") == "yes" or v == "pedestrian") else None
            if v in ("grass", "park", "garden", "meadow", "village_green", "common", "recreation_ground", "grassland"):
                return "green"
            if v in ("forest", "wood", "scrub", "wetland"):
                return "woods"
            if v in ("water",) or tags.get("water"):
                return "water"
            if v in ("pitch", "track", "stadium", "sports_centre", "playground"):
                return "sport"
            if v == "parking":
                return "parking"
            if v == "square":
                return "plaza"
            if v == "university":
                return "campus"
            return v
    if tags.get("water"):
        return "water"
    return None


def area_props(oid: str, tags: dict, kind: str, ring: list) -> dict:
    return {
        "osm_id": oid,
        "kind": kind,
        "name": tags.get("name"),
        "surface": tags.get("surface"),
        "sport": tags.get("sport"),
        "area_m2": r2(abs(geo.polygon_area(ring))) if len(ring) >= 3 else 0.0,
    }


def building_feature(oid: str, tags: dict, rings: list) -> dict:
    h, mh, src = building_heights(tags)
    outer = rings[0]
    cx, cy = geo.polygon_centroid(outer[:-1] if outer[0] == outer[-1] else outer)
    return feature("Polygon", rings, {
        "osm_id": oid,
        "name": tags.get("name"),
        "building": tags.get("building") or tags.get("building:part"),
        "is_part": "building:part" in tags,
        "height_m": h,
        "min_height_m": mh,
        "height_source": src,
        "levels": parse_float(tags.get("building:levels")),
        "material": tags.get("building:material"),
        "colour": tags.get("building:colour"),
        "roof_shape": tags.get("roof:shape"),
        "start_date": tags.get("start_date"),
        "centroid": [r2(cx), r2(cy)],
        "area_m2": r2(abs(geo.polygon_area(outer))),
    })


# ---------------------------------------------------------------------------
# Landmark resolution
# ---------------------------------------------------------------------------
@dataclass
class Candidate:
    oid: str
    name: str
    anchor: tuple[float, float]
    kind: str  # node | polygon | line
    area: float
    tags: dict
    ring: Optional[list] = None


def element_candidate(ctx: Ctx, el: dict) -> Optional[Candidate]:
    tags = el.get("tags") or {}
    name = tags.get("name") or tags.get("official_name") or tags.get("alt_name")
    if not name:
        return None
    oid = f"{el['type']}/{el['id']}"
    if el["type"] == "node":
        return Candidate(oid, name, ctx.xy(el["lat"], el["lon"]), "node", 0.0, tags)
    if el["type"] == "way" and el.get("geometry"):
        pts = [list(ctx.xy(p["lat"], p["lon"])) for p in el["geometry"] if p]
        if len(pts) < 2:
            return None
        if is_closed(el):
            ring = pts[:-1]
            return Candidate(oid, name, geo.polygon_centroid(ring), "polygon", abs(geo.polygon_area(ring)), tags, ring)
        return Candidate(oid, name, line_midpoint(pts), "line", 0.0, tags)
    if el["type"] == "relation":
        outers, _ = relation_rings(ctx, el)
        if outers:
            ring = max(outers, key=lambda r: abs(geo.polygon_area(r)))[:-1]
            return Candidate(oid, name, geo.polygon_centroid(ring), "polygon", abs(geo.polygon_area(ring)), tags, ring)
    return None


def line_midpoint(pts: list) -> tuple[float, float]:
    total = sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
    if total == 0:
        return pts[0][0], pts[0][1]
    acc = 0.0
    for i in range(len(pts) - 1):
        d = math.dist(pts[i], pts[i + 1])
        if acc + d >= total / 2:
            t = (total / 2 - acc) / d if d else 0
            return pts[i][0] + t * (pts[i + 1][0] - pts[i][0]), pts[i][1] + t * (pts[i + 1][1] - pts[i][1])
        acc += d
    return pts[-1][0], pts[-1][1]


def resolve_named(ctx: Ctx, cands: list, lm: dict, max_dist: float) -> tuple[Optional[Candidate], list]:
    fb = ctx.xy(lm["fallback"]["lat"], lm["fallback"]["lon"])
    pats = [re.compile(p, re.I) for p in lm["osm"].get("name_patterns", [])]
    for pat in pats:  # earlier patterns win
        hits = [c for c in cands if pat.search(c.name) and math.dist(c.anchor, fb) <= max_dist]
        if not hits:
            continue
        # Prefer real footprints (building/area) over nodes and lines, then size, then proximity.
        def score(c: Candidate):
            rank = {"polygon": 0, "node": 1, "line": 2}[c.kind]
            if c.kind == "polygon" and c.tags.get("building:part"):
                rank = 1
            return (rank, -c.area, math.dist(c.anchor, fb))
        hits.sort(key=score)
        others = [c.oid for c in hits[1:6]]
        return hits[0], others
    return None, []


def resolve_street_between(ctx: Ctx, roads: list, lm: dict) -> Optional[dict]:
    spec = lm["osm"]
    street = re.compile(spec["street"], re.I)
    a_pat = re.compile(spec["from_cross_street"], re.I)
    b_pat = re.compile(spec["to_cross_street"], re.I)
    street_ways = [f for f in roads if f["properties"].get("name") and street.search(f["properties"]["name"])
                   and f["properties"].get("nodes")]
    if not street_ways:
        return None
    graph: dict[int, list] = {}
    node_xy: dict[int, tuple] = {}
    for f in street_ways:
        nodes, coords = f["properties"]["nodes"], f["geometry"]["coordinates"]
        for i, nid in enumerate(nodes):
            node_xy[nid] = (coords[i][0], coords[i][1])
            if i:
                d = math.dist(coords[i - 1][:2], coords[i][:2])
                graph.setdefault(nodes[i - 1], []).append((nid, d))
                graph.setdefault(nid, []).append((nodes[i - 1], d))

    def cross_nodes(pat) -> set:
        s = set()
        for f in roads:
            n = f["properties"].get("name")
            if n and pat.search(n) and f["properties"].get("nodes"):
                s.update(x for x in f["properties"]["nodes"] if x in graph)
        return s

    starts, goals = cross_nodes(a_pat), cross_nodes(b_pat)
    if not starts or not goals:
        return None
    # Multi-source Dijkstra from every intersection with the first cross street.
    dist, prev, heap = {}, {}, []
    for s in starts:
        dist[s] = 0.0
        heappush(heap, (0.0, s))
    end = None
    while heap:
        d, u = heappop(heap)
        if d > dist.get(u, math.inf):
            continue
        if u in goals:
            end = u
            break
        for v, w in graph.get(u, []):
            nd = d + w
            if nd < dist.get(v, math.inf):
                dist[v], prev[v] = nd, u
                heappush(heap, (nd, v))
    if end is None:
        return None
    path = [end]
    while path[-1] in prev:
        path.append(prev[path[-1]])
    path.reverse()
    pts = [list(node_xy[n]) for n in path]
    return {"path": pts, "length_m": r2(dist[end]), "anchor": line_midpoint(pts)}


def spawn_for(anchor: tuple, cand: Optional[Candidate], walk_lines: list, buildings: list,
              force_snap: bool = False) -> tuple[tuple, float, str]:
    """Pick a standing spot near the landmark and a heading that faces it."""
    needs_snap = force_snap or (cand is not None and cand.kind == "polygon" and (
        "building" in cand.tags or cand.tags.get("natural") == "water" or "water" in cand.tags))
    needs_snap = needs_snap or (cand is not None and cand.kind == "node" and cand.tags.get("man_made") == "tower")
    if not needs_snap or not walk_lines:
        return anchor, 0.0, "anchor"
    best = None
    for line in walk_lines:
        cx, cy, d = geo.closest_point_on_polyline(anchor[0], anchor[1], line)
        if d < 4.0 and cand is not None and cand.kind == "node":
            continue  # too close to a node landmark (e.g. inside the tower base)
        if any(geo.point_in_polygon(cx, cy, b) for b in buildings_near(buildings, cx, cy)):
            continue
        if best is None or d < best[2]:
            best = (cx, cy, d)
    if best is None or best[2] > 150.0:
        if cand is not None and cand.ring:
            return outside_footprint(anchor, cand.ring)
        return anchor, 0.0, "anchor"
    spot = (r2(best[0]), r2(best[1]))
    return spot, round(geo.bearing_deg(spot, anchor), 1), "nearest_path"


def outside_footprint(anchor: tuple, ring: list, margin: float = 3.0) -> tuple[tuple, float, str]:
    """No path nearby: stand just outside the closest wall, facing the landmark."""
    closed = list(ring) + [ring[0]]
    bx, by, _ = geo.closest_point_on_polyline(anchor[0], anchor[1], closed)
    dx, dy = bx - anchor[0], by - anchor[1]
    d = math.hypot(dx, dy) or 1.0
    spot = (r2(bx + dx / d * margin), r2(by + dy / d * margin))
    return spot, round(geo.bearing_deg(spot, anchor), 1), "outside_footprint"


def buildings_near(buildings: list, x: float, y: float, radius: float = 80.0) -> list:
    out = []
    for b in buildings:
        bx, by, bX, bY = b["_bbox"]
        if bx - radius <= x <= bX + radius and by - radius <= y <= bY + radius:
            out.append(b["_ring"])
    return out


def resolve_landmarks(osm: dict, ctx: Ctx, layers: dict, landmarks: list, max_dist: float = 1500.0):
    cands = [c for c in (element_candidate(ctx, el) for el in osm.get("elements", [])) if c]
    walk_lines = [
        [p[:2] for p in f["geometry"]["coordinates"]]
        for f in layers["roads"]
        if f["properties"].get("highway") in WALKABLE_FOR_SPAWN and not f["properties"].get("tunnel")
        and not f["properties"].get("bridge")
    ]
    bld = []
    for f in layers["buildings"]:
        ring = f["geometry"]["coordinates"][0]
        bld.append({"_ring": ring, "_bbox": geo.bbox_of(ring)})

    pois, report = [], []
    for lm in landmarks:
        entry: dict[str, Any] = {"id": lm["id"], "name": lm["name"]}
        cand, others, extra = None, [], {}
        kind = lm["osm"].get("kind", "named")
        if kind == "street_between":
            res = resolve_street_between(ctx, layers["roads"], lm)
            if res:
                anchor, source = res["anchor"], "osm"
                extra = {"path_m": res["path"], "length_m": res["length_m"]}
                entry["osm"] = f"street between cross streets ({res['length_m']} m)"
            else:
                anchor, source = ctx.xy(lm["fallback"]["lat"], lm["fallback"]["lon"]), "fallback"
        else:
            cand, others = resolve_named(ctx, cands, lm, max_dist)
            if cand:
                anchor, source = cand.anchor, "osm"
                entry["osm"] = f"{cand.oid} '{cand.name}' ({cand.kind})"
            else:
                anchor, source = ctx.xy(lm["fallback"]["lat"], lm["fallback"]["lon"]), "fallback"
        fb = ctx.xy(lm["fallback"]["lat"], lm["fallback"]["lon"])
        entry["source"] = source
        entry["offset_from_fallback_m"] = r2(math.dist(anchor, fb))
        if others:
            entry["other_matches"] = others

        spawn, heading, how = spawn_for(anchor, cand, walk_lines, bld, force_snap=(kind == "street_between"))
        if source == "fallback" and "spawn" in lm["fallback"]:
            # Hand-picked standing spot for estimates (e.g. not inside the Belltower).
            fs = lm["fallback"]["spawn"]
            spawn, heading, how = ctx.xy(fs["lat"], fs["lon"]), float(fs.get("heading", 0.0)), "fallback_spawn"
        if kind == "street_between" and extra.get("path_m") and len(extra["path_m"]) >= 2 and how == "nearest_path":
            # Face along the street (toward its far end) rather than at its midpoint.
            heading = round(geo.bearing_deg(extra["path_m"][0], extra["path_m"][-1]), 1)
        lat, lon, _ = ctx.frame.to_geodetic(spawn[0], spawn[1], 0.0)
        alat, alon, _ = ctx.frame.to_geodetic(anchor[0], anchor[1], 0.0)
        z = ctx.dem.sample_enu(spawn[0], spawn[1]) if ctx.dem is not None else None
        elevation = r2(ctx.frame.h0 + z) if z is not None else None
        poi = {
            "id": lm["id"],
            "name": lm["name"],
            "lat": round(lat, 7),
            "lon": round(lon, 7),
            "elevation_m": elevation,
            "area": lm["area"],
            "priority": lm["priority"],
            "spawn_yaw": heading,
            "aliases": lm.get("aliases", []),
            "notes": lm.get("notes", ""),
            "anchor_lat": round(alat, 7),
            "anchor_lon": round(alon, 7),
            "x_m": spawn[0],
            "y_m": spawn[1],
            "z_m": r2(z) if z is not None else None,
            "source": source,
            "spawn_rule": how,
            "osm_ref": cand.oid if cand else None,
        }
        if cand is not None and cand.ring:
            poi["footprint_m"] = [[r2(p[0]), r2(p[1])] for p in geo.simplify(cand.ring + [cand.ring[0]], 0.5)]
        if extra.get("path_m"):
            poi["path_m"] = [[r2(p[0]), r2(p[1])] for p in geo.simplify(extra["path_m"], 0.5)]
        pois.append(poi)
        report.append(entry)
    return pois, report


# ---------------------------------------------------------------------------
# Minimap
# ---------------------------------------------------------------------------
def flat(points: list, tol: float) -> list:
    out = []
    for p in geo.simplify([q[:2] for q in points], tol):
        out += [round(p[0], 1), round(p[1], 1)]
    return out


def build_minimap(layers: dict, pois: list, frame: geo.LocalFrame) -> dict:
    roads, paths, rail = [], [], []
    for f in layers["roads"]:
        c = f["properties"]["class"]
        if f["properties"].get("tunnel"):
            continue
        line = flat(f["geometry"]["coordinates"], 0.75)
        if len(line) < 4:
            continue
        item = {"w": f["properties"].get("width_m", 3.0), "p": line}
        if f["properties"].get("name") and c == "road":
            item["n"] = f["properties"]["name"]
        {"road": roads, "path": paths, "rail": rail}[c].append(item)
    buildings = []
    for f in layers["buildings"]:
        if f["properties"].get("is_part"):
            continue
        item = {"p": flat(f["geometry"]["coordinates"][0], 0.5), "h": f["properties"]["height_m"]}
        if f["properties"].get("name"):
            item["n"] = f["properties"]["name"]
        buildings.append(item)
    areas = []
    for f in layers["areas"]:
        k = f["properties"]["kind"]
        if k in ("green", "water", "plaza", "sport", "woods", "parking"):
            item = {"k": k, "p": flat(f["geometry"]["coordinates"][0], 1.0)}
            if f["properties"].get("name"):
                item["n"] = f["properties"]["name"]
            areas.append(item)
    all_xy = [(x, y) for b in buildings for x, y in zip(b["p"][::2], b["p"][1::2])]
    bounds = geo.bbox_of(all_xy) if all_xy else (0, 0, 0, 0)
    return {
        "version": 1,
        "frame": "local_enu",
        "units": "m",
        "origin": {"lat": frame.lat0, "lon": frame.lon0, "height_ellipsoid_m": frame.h0},
        "bounds": [round(v, 1) for v in bounds],
        "roads": roads,
        "paths": paths,
        "rail": rail,
        "buildings": buildings,
        "areas": areas,
        "pois": [{"id": p["id"], "n": p["name"], "x": p["x_m"], "y": p["y_m"], "pr": p["priority"]} for p in pois],
    }


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def load_origin(processed: Path) -> geo.LocalFrame:
    origin_file = processed / "origin.json"
    if origin_file.exists():
        o = json.loads(origin_file.read_text())
        return geo.LocalFrame(o["lat"], o["lon"], o["height_ellipsoid_m"])
    return geo.LocalFrame(config.ORIGIN_LAT, config.ORIGIN_LON, config.ORIGIN_HEIGHT_DEFAULT)


def strip_internal(layers: dict) -> None:
    for f in layers["roads"]:
        f["properties"].pop("nodes", None)


def write_json(path: Path, data: Any) -> None:
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--osm", default=str(config.RAW_OSM))
    ap.add_argument("--out", default=str(config.DATA_PROCESSED))
    ap.add_argument("--landmarks", default=str(config.LANDMARKS_FILE))
    ap.add_argument("--no-dem", action="store_true", help="ignore the lidar heightmap even if present")
    args = ap.parse_args(argv)

    osm_path, out = Path(args.osm), Path(args.out)
    if not osm_path.exists():
        print(f"[build_geojson] missing {osm_path}; run fetch_osm.py first", file=sys.stderr)
        return 2
    out.mkdir(parents=True, exist_ok=True)
    osm = json.loads(osm_path.read_text())
    frame = load_origin(out)

    dem = None
    if not args.no_dem and (out / "heightmap_hero.json").exists():
        from fetch_lidar import HeightmapSampler

        dem = HeightmapSampler.load(out / "heightmap_hero.json")
    ctx = Ctx(frame, dem)

    t0 = time.time()
    layers = build_layers(osm, ctx)
    landmarks = json.loads(Path(args.landmarks).read_text())["landmarks"]
    pois, report = resolve_landmarks(osm, ctx, layers, landmarks)
    minimap = build_minimap(layers, pois, frame)
    strip_internal(layers)

    for name in ("roads", "buildings", "areas", "props", "bus_routes"):
        write_json(out / f"{name}.geojson", fc(layers[name], frame, name))
    origin_meta = {"lat": frame.lat0, "lon": frame.lon0, "height_ellipsoid_m": frame.h0}
    pois_doc = {
        "version": 1,
        "origin": origin_meta,
        "elevation": "WGS84 ellipsoidal metres (null = snap to ground at runtime)",
        "spawn_yaw": "compass heading in degrees, 0 = north, clockwise",
        "pois": pois,
    }
    (out / "pois.json").write_text(json.dumps(pois_doc, indent=1, ensure_ascii=False))
    write_json(out / "minimap.json", minimap)

    manifest = {
        "generated_unix": int(time.time()),
        "osm_source": osm_path.name,
        "osm_meta": osm.get("wolf_meta"),
        "osm_timestamp": (osm.get("osm3s") or {}).get("timestamp_osm_base"),
        "origin": origin_meta,
        "dem": dem is not None,
        "counts": {k: len(v) for k, v in layers.items()},
        "landmarks": report,
        "attribution": "© OpenStreetMap contributors (ODbL). Elevation: USGS 3DEP (public domain).",
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))

    print(f"[build_geojson] {manifest['counts']} in {time.time() - t0:.1f}s")
    unresolved = [r["id"] for r in report if r["source"] != "osm"]
    for r in report:
        print(f"  {r['id']:<24} {r['source']:<8} {r.get('osm', '')}  (offset from estimate {r['offset_from_fallback_m']} m)")
    if unresolved:
        print(f"[build_geojson] WARNING: {len(unresolved)} landmark(s) fell back to estimates: {', '.join(unresolved)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
