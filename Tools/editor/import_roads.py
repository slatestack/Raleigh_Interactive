"""Phase 3: import OSM road / path / rail centerlines as AWolfRoadSpline actors.

Reads data/processed/roads.geojson (local ENU metres) and spawns one spline per
way into the open level (L_NCState), under the "OSM/<class>" outliner folders.
Existing AWolfRoadSpline actors are replaced.

    py "Tools/editor/import_roads.py"                    # hero zone, all classes
    py "Tools/editor/import_roads.py --area campus"      # everything (slow: thousands of actors)
    py "Tools/editor/import_roads.py --classes road path --drape"

--drape line-traces every point onto whatever is loaded under it (landscape or
Google tiles). Fly the editor camera over the area first so the tiles are loaded.
Points that already have lidar heights (inside the heightmap) keep them.
"""
from __future__ import annotations

import argparse
import shlex
import sys

import unreal

import os as _os
import sys as _sys

# Make the sibling helper module importable however this script is launched
# (editor console, -ExecutePythonScript, or the headless commandlet).
try:
    _HERE = _os.path.dirname(_os.path.abspath(__file__))
except NameError:
    _HERE = _os.path.join(_os.path.abspath(unreal.Paths.project_dir()), "Tools", "editor")
if _HERE not in _sys.path:
    _sys.path.insert(0, _HERE)

import wolf_editor as W


def parse_args():
    ap = argparse.ArgumentParser()
    ap.add_argument("--area", choices=["hero", "campus"], default="hero")
    ap.add_argument("--classes", nargs="*", default=["road", "path", "rail"])
    ap.add_argument("--drape", action="store_true")
    ap.add_argument("--keep", action="store_true", help="do not delete existing splines")
    argv = sys.argv[1:]
    if len(argv) == 1 and " " in argv[0]:
        argv = shlex.split(argv[0])
    return ap.parse_args(argv)


def hero_box_enu():
    """Hero zone rectangle in ENU metres (the heightmap extent, else the config bbox)."""
    hm = W.load_processed("heightmap_hero.json")
    if hm:
        return hm["x_min_m"], hm["y_min_m"], hm["x_max_m"], hm["y_max_m"]
    import geo  # Tools/pipeline/geo.py

    o = W.origin()
    frame = geo.LocalFrame(o["lat"], o["lon"], o["height"])
    s, w, n, e = W.pipeline_config.HERO_BBOX
    corners = [frame.to_enu_2d(la, lo) for la in (s, n) for lo in (w, e)]
    return min(c[0] for c in corners), min(c[1] for c in corners), max(c[0] for c in corners), max(c[1] for c in corners)


def main() -> None:
    args = parse_args()
    roads = W.load_processed("roads.geojson")
    if not roads:
        W.warn("data/processed/roads.geojson missing: run Tools/pipeline/build_all.py first.")
        return

    box = hero_box_enu() if args.area == "hero" else None
    feats = []
    for f in roads["features"]:
        p = f["properties"]
        if p.get("class") not in args.classes:
            continue
        pts = f["geometry"]["coordinates"]
        if box and not any(box[0] <= q[0] <= box[2] and box[1] <= q[1] <= box[3] for q in pts):
            continue
        feats.append(f)

    if not args.keep:
        n = W.delete_actors_of_class(unreal.WolfRoadSpline)
        W.log(f"removed {n} old splines")

    spawned = draped = 0
    with unreal.ScopedSlowTask(len(feats), "Importing OSM splines") as task:
        task.make_dialog(True)
        for f in feats:
            if task.should_cancel():
                break
            task.enter_progress_frame(1)
            p = f["properties"]
            pts = f["geometry"]["coordinates"]
            has_z = all(len(q) >= 3 for q in pts)
            name = p.get("name") or p.get("highway") or p.get("railway") or "way"
            actor = W.spawn(unreal.WolfRoadSpline,
                            label=f"OSM_{p.get('class')}_{name}_{p['osm_id'].split('/')[-1]}",
                            folder=f"OSM/{p.get('class')}/{p.get('highway') or p.get('railway') or 'other'}")
            W.set_props(actor, {
                "osm_id": p["osm_id"],
                "road_class": p.get("class") or "",
                "highway": p.get("highway") or p.get("railway") or "",
                "street_name": p.get("name") or "",
                "width_m": float(p.get("width_m") or 3.0),
                "surface": p.get("surface") or "",
                "bridge": bool(p.get("bridge")),
                "tunnel": bool(p.get("tunnel")),
                "layer": int(p.get("layer") or 0),
            })
            actor.set_points_from_enu_metres([unreal.Vector(q[0], q[1], q[2] if has_z else 0.0) for q in pts], has_z)
            if args.drape and not has_z and not p.get("bridge") and not p.get("tunnel"):
                draped += 1 if actor.drape_to_ground() > 0 else 0
            spawned += 1

    W.levels().save_current_level()
    W.log(f"imported {spawned} splines ({args.area}, classes {args.classes}); draped {draped}")
    W.log("Check alignment: in the viewport the red (road) and yellow (path) splines should sit on the Google mesh "
          "within 1 m. In PIE, 'showroads 1' draws them in-game.")


main()
