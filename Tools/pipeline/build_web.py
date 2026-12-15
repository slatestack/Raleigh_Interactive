"""Build the browser game's map file from the Overture slice.

    python fetch_overture.py     # once: downloads data/raw/overture/*.geojson
    python build_web.py          # writes web/public/data/campus.json

Everything is converted to local metres around the Memorial Belltower:
x = east, y = north (the game maps y to -Z in three.js). Geometry is clipped to
config.GAME_BBOX, simplified a little and rounded to 0.1 m to keep the file small.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys

import shapely
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, shape
from shapely.ops import nearest_points

import config
import geo

RAW = os.path.join(config.RAW_DIR, "overture")
OUT = config.REPO_ROOT / "web" / "public" / "data" / "campus.json"

# Road widths (m) by Overture segment class; footpaths are drawn narrower and paler.
ROAD_WIDTH = {
    "motorway": 16, "trunk": 14, "primary": 13, "secondary": 11, "tertiary": 9.5,
    "residential": 7, "unclassified": 6.5, "living_street": 6, "service": 4.5,
    "track": 3.5, "unknown": 5,
}
PATH_CLASSES = {"footway": 2.6, "path": 2.2, "cycleway": 2.6, "steps": 2.4, "pedestrian": 4, "bridleway": 2.2, "sidewalk": 2.2, "crosswalk": 3}

# Ground areas the game paints, by Overture land_use / land_cover / water class.
AREA_KIND = {
    "pitch": "pitch", "stadium": "pitch", "track": "track",
    "park": "grass", "garden": "grass", "grass": "grass", "recreation_ground": "grass", "playground": "grass",
    "village_green": "grass", "cemetery": "grass", "golf_course": "grass", "meadow": "grass", "theme_park": "grass",
    "pedestrian": "plaza", "plaza": "plaza", "parking": "parking",
    "construction": "dirt", "brownfield": "dirt", "barren": "dirt",
    "forest": "woods", "wood": "woods", "shrub": "woods", "nature_reserve": "woods",
    "pond": "water", "lake": "water", "basin": "water", "reservoir": "water", "water": "water",
    "swimming_pool": "pool", "river": "water",
}


def load(name):
    path = os.path.join(RAW, f"{name}.geojson")
    if not os.path.exists(path):
        print(f"[build_web] missing {path}: run fetch_overture.py first")
        return []
    with open(path, encoding="utf-8") as f:
        return json.load(f)["features"]


class Projector:
    def __init__(self):
        self.frame = geo.LocalFrame(config.ORIGIN_LAT, config.ORIGIN_LON, 0.0)

    def xy(self, lon, lat):
        e, n, _ = self.frame.to_enu(lat, lon, 0.0)
        return e, n

    def geom(self, g):
        return shapely.transform(g, lambda a: _vec(self, a))


def _vec(p, arr):
    import numpy as np
    out = np.empty_like(arr)
    for i, (lon, lat) in enumerate(arr):
        out[i] = p.xy(lon, lat)
    return out


def flat(coords, close=False):
    pts = list(coords)
    if close and len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    out = []
    for x, y in pts:
        out += [round(x, 1), round(y, 1)]
    return out


def polys(g):
    if g.is_empty:
        return []
    if isinstance(g, Polygon):
        return [g]
    if isinstance(g, MultiPolygon):
        return list(g.geoms)
    if hasattr(g, "geoms"):
        return [p for x in g.geoms for p in polys(x)]
    return []


def lines(g):
    if g.is_empty:
        return []
    if isinstance(g, LineString):
        return [g]
    if isinstance(g, MultiLineString):
        return list(g.geoms)
    if hasattr(g, "geoms"):
        return [l for x in g.geoms for l in lines(x)]
    return []


def name_of(props):
    """Primary name; some features list several separated by ';' (keep the first)."""
    name = ((props.get("names") or {}).get("primary") or "").replace("\u200e", "")
    return name.split(";")[0].strip()


def building_height(props, area_m2, rng):
    h = props.get("height")
    if h and h > 1.5:
        return float(h)
    floors = props.get("num_floors")
    if floors:
        return floors * 3.6 + 1.0
    cls = (props.get("class") or props.get("subtype") or "").lower()
    if cls in ("house", "detached", "semidetached_house", "bungalow", "shed", "garage", "garages", "hut", "roof", "carport"):
        return 3.2 if cls in ("shed", "garage", "garages", "hut", "roof", "carport") else 7.0
    if cls == "parking":
        return 12.0
    if cls in ("university", "college", "school", "library", "dormitory", "education"):
        return 12.0 + rng * 8.0
    if area_m2 < 120:
        return 4.0
    return 7.0 + rng * 7.0


def building_style(props, name):
    cls = (props.get("class") or props.get("subtype") or "").lower()
    n = name.lower()
    if cls in ("parking",) or "parking deck" in n or "parking" in n:
        return "concrete"
    if cls in ("roof", "carport"):
        return "roof"
    if cls in ("house", "detached", "residential", "apartments", "semidetached_house", "bungalow"):
        return "house"
    if cls in ("commercial", "retail", "office", "industrial", "warehouse", "supermarket", "service"):
        return "shop"
    if cls in ("university", "college", "school", "library", "dormitory", "education", "civic", "religious", "church"):
        return "brick"
    if re.search(r"hall|library|center|centre|building|union|coliseum|gym|lab|annex|plant|house$", n):
        return "brick"
    return "brick"  # campus default: NC State red brick


def stable_rand(s):
    h = 2166136261
    for ch in s:
        h = ((h ^ ord(ch)) * 16777619) & 0xFFFFFFFF
    return (h % 10000) / 10000.0


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", default=str(OUT))
    a = ap.parse_args(argv)

    P = Projector()
    s, w, n, e = config.GAME_BBOX
    clip_ll = shapely.box(w, s, e, n)
    clip = P.geom(clip_ll)
    minx, miny, maxx, maxy = clip.bounds

    # ---- buildings -----------------------------------------------------------
    buildings, footprints = [], []
    for f in load("building"):
        props = f["properties"]
        g = shape(f["geometry"]).intersection(clip_ll)
        name = name_of(props)
        for poly in polys(P.geom(g)):
            poly = poly.simplify(0.3)
            if poly.area < 12:
                continue
            ring = list(poly.exterior.coords)
            r = stable_rand(props.get("id", name) or str(ring[0]))
            h = building_height(props, poly.area, r)
            item = {"h": round(min(h, 80.0), 1), "s": building_style(props, name), "n": name, "p": flat(ring, close=True)}
            cls = (props.get("class") or "").lower()
            if cls:
                item["c"] = cls
            # real-world attributes, where the map has them
            if props.get("height") or props.get("num_floors"):
                item["hd"] = 1                       # height comes from data, not a guess
            if props.get("num_floors"):
                item["f"] = int(props["num_floors"])
            for key, short in (("facade_material", "fm"), ("roof_shape", "rs"), ("roof_material", "rm")):
                if props.get(key):
                    item[short] = str(props[key]).lower()
            if props.get("roof_height"):
                item["rh"] = round(float(props["roof_height"]), 1)
            buildings.append(item)
            footprints.append((poly, name))
    # tallest last so the label lookup prefers... (order does not matter for rendering)

    # ---- roads and paths -------------------------------------------------------
    roads = []
    for f in load("segment"):
        props = f["properties"]
        sub, cls = props.get("subtype"), props.get("class") or "unknown"
        g = P.geom(shape(f["geometry"]).intersection(clip_ll))
        name = name_of(props)
        if sub == "rail":
            kind, width = "rail", 3.0
        elif cls in PATH_CLASSES:
            kind, width = ("steps" if cls == "steps" else "path"), PATH_CLASSES[cls]
        elif sub == "road":
            kind, width = "road", ROAD_WIDTH.get(cls, 5.0)
        else:
            continue
        for ln in lines(g):
            ln = ln.simplify(0.4)
            if ln.length < 1.0:
                continue
            item = {"k": kind, "c": cls, "w": width, "p": flat(ln.coords)}
            if name:
                item["n"] = name
            roads.append(item)
    # draw order: paths under roads
    order = {"path": 0, "steps": 0, "rail": 1, "road": 2}
    roads.sort(key=lambda r: (order[r["k"]], r["w"]))

    # ---- ground areas -----------------------------------------------------------
    areas = []
    for src in ("land_cover", "land_use", "water"):
        for f in load(src):
            props = f["properties"]
            cls = (props.get("class") or props.get("subtype") or "").lower()
            kind = AREA_KIND.get(cls)
            if not kind:
                continue
            geom = shape(f["geometry"])
            if src == "water" and geom.geom_type in ("LineString", "MultiLineString"):
                for ln in lines(P.geom(geom.intersection(clip_ll))):
                    roads.append({"k": "stream", "c": cls, "w": 3.0, "p": flat(ln.simplify(0.8).coords)})
                continue
            for poly in polys(P.geom(geom.intersection(clip_ll))):
                poly = poly.simplify(0.8 if src == "land_cover" else 0.4)
                if poly.area < 20:
                    continue
                item = {"k": kind, "p": flat(poly.exterior.coords, close=True)}
                holes = [flat(h.coords, close=True) for h in poly.interiors if Polygon(h).area > 20]
                if holes:
                    item["holes"] = holes
                nm = name_of(props)
                if nm:
                    item["n"] = nm
                areas.append(item)
    # paint order: woods < grass < pitch/track < plaza/parking < water
    rank = {"woods": 0, "dirt": 1, "grass": 2, "pitch": 3, "track": 3, "parking": 4, "plaza": 4, "water": 5, "pool": 6}
    areas.sort(key=lambda a: rank.get(a["k"], 2))

    # ---- landmarks ------------------------------------------------------------------
    places = [(name_of(f["properties"]), P.geom(shape(f["geometry"]))) for f in load("place")]
    land_use = [(name_of(f["properties"]), P.geom(shape(f["geometry"]))) for f in load("land_use")]
    paths = [(r.get("n", ""), LineString(list(zip(r["p"][0::2], r["p"][1::2])))) for r in roads if r["k"] in ("path", "steps") and len(r["p"]) >= 4]
    walk_lines = [LineString(list(zip(r["p"][0::2], r["p"][1::2]))) for r in roads if r["k"] in ("path", "road") and len(r["p"]) >= 4]
    walk_union = shapely.union_all(walk_lines) if walk_lines else None
    fp_union = shapely.union_all([p for p, _ in footprints]) if footprints else None

    with open(config.LANDMARKS_FILE, encoding="utf-8") as fh:
        registry = json.load(fh)["landmarks"]
    landmarks = []
    for lm in registry:
        fb = lm["fallback"]
        fx, fy = P.xy(fb["lon"], fb["lat"])
        anchor, src, footprint = None, "fallback", None
        pats = [re.compile(p, re.I) for p in lm.get("match", [])]

        def near(geom):
            c = geom.representative_point() if geom.geom_type.endswith("Polygon") else geom.centroid
            return math.hypot(c.x - fx, c.y - fy)

        for pool, label in ((footprints, "building"), (land_use, "area"), (places, "place"), (paths, "path")):
            cands = [(g, nm) for g, nm in ((x[0], x[1]) if label == "building" else (x[1], x[0]) for x in pool)
                     if nm and any(p.search(nm) for p in pats)]
            if cands:
                g, _ = min(cands, key=lambda c: near(c[0]))
                if near(g) < 800:
                    if g.geom_type.endswith("Polygon"):
                        footprint = g if label == "building" else None
                        c = g.representative_point() if label != "building" else g.centroid
                        if label == "building" and not g.contains(c):
                            c = g.representative_point()
                    else:
                        c = g.interpolate(0.5, normalized=True) if g.geom_type == "LineString" else g.centroid
                    anchor, src = (c.x, c.y), label
                    break
        if anchor is None:
            anchor = (fx, fy)
        ax, ay = anchor

        # Spawn: explicit fallback spawn, else the nearest walkable point outside any building.
        if "spawn" in fb and src == "fallback":
            sx, sy = P.xy(fb["spawn"]["lon"], fb["spawn"]["lat"])
            heading = fb["spawn"].get("heading", 0.0)
        else:
            sx, sy = ax, ay
            if footprint is not None or (fp_union is not None and fp_union.contains(Point(ax, ay))):
                target = footprint if footprint is not None else Point(ax, ay)
                if walk_union is not None:
                    q = nearest_points(walk_union, target.buffer(6) if footprint is not None else target)[0]
                    sx, sy = q.x, q.y
                    if math.hypot(sx - ax, sy - ay) > 150:
                        b = footprint.exterior if footprint is not None else Point(ax, ay).buffer(5).exterior
                        q = b.interpolate(b.project(Point(ax, ay - 1000)))
                        sx, sy = q.x, q.y - 4
            # Stand back far enough to see the whole landmark (about 28 m), if that spot is free.
            if src == "building" and fp_union is not None:
                dx, dy = sx - ax, sy - ay
                d = math.hypot(dx, dy)
                if 0.5 < d < 28:
                    for want in (28, 24, 20, 16):
                        tx, ty = ax + dx / d * want, ay + dy / d * want
                        if not fp_union.buffer(1.0).contains(Point(tx, ty)):
                            sx, sy = tx, ty
                            break
            heading = geo.bearing_deg((sx, sy), (ax, ay)) if math.hypot(ax - sx, ay - sy) > 1 else fb.get("spawn", {}).get("heading", 0.0)
        inside = minx <= ax <= maxx and miny <= ay <= maxy
        if not inside:
            print(f"[build_web] {lm['id']}: outside the game area, skipped")
            continue
        landmarks.append({
            "id": lm["id"], "name": lm["name"], "area": lm.get("area", ""), "priority": lm.get("priority", 3),
            "aliases": lm.get("aliases", []), "blurb": lm.get("blurb", ""),
            "x": round(ax, 1), "y": round(ay, 1), "sx": round(sx, 1), "sy": round(sy, 1),
            "heading": round(heading, 1), "src": src,
        })
        print(f"[build_web] {lm['id']:<24} {src:<9} anchor ({ax:7.1f},{ay:7.1f}) spawn ({sx:7.1f},{sy:7.1f})")

    terrain = None
    tpath = os.path.join(config.RAW_DIR, "terrain.json")
    if os.path.exists(tpath):
        with open(tpath, encoding="utf-8") as fh:
            terrain = json.load(fh)
    else:
        print("[build_web] no data/raw/terrain.json: the ground will be flat (run fetch_terrain.py)")
    out = {
        "version": 1,
        "terrain": terrain,
        "origin": {"lat": config.ORIGIN_LAT, "lon": config.ORIGIN_LON, "name": "Memorial Belltower"},
        "bounds": [round(minx, 1), round(miny, 1), round(maxx, 1), round(maxy, 1)],
        "attribution": "Map data: Overture Maps Foundation; © OpenStreetMap contributors (ODbL)",
        "buildings": buildings, "roads": roads, "areas": areas, "landmarks": landmarks,
    }
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    size = os.path.getsize(a.out)
    print(f"[build_web] {len(buildings)} buildings, {len(roads)} roads/paths, {len(areas)} areas, {len(landmarks)} landmarks -> {a.out} ({size/1e6:.2f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
