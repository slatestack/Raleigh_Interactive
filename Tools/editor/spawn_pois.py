"""Phase 3: build the DT_POIs DataTable and place AWolfPOIMarker actors.

    py "Tools/editor/spawn_pois.py"              # DT_POIs + a marker per landmark
    py "Tools/editor/spawn_pois.py --validate"   # only the five alignment landmarks

DT_POIs (/Game/WolfpackCity/Data/DT_POIs) is generated from
data/processed/pois.json; the runtime falls back to the JSON if it is missing.
Each marker stands at the landmark's spawn point; its tall red beam (visible in
the editor, and in game after 'showpois 1') marks the OSM landmark position.
"""
from __future__ import annotations

import argparse
import json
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

VALIDATION_SET = ["belltower", "brickyard", "talley", "dh_hill", "free_expression_tunnel"]


def parse_args():
    ap = argparse.ArgumentParser()
    ap.add_argument("--validate", action="store_true")
    ap.add_argument("--no-table", action="store_true")
    argv = sys.argv[1:]
    if len(argv) == 1 and " " in argv[0]:
        argv = shlex.split(argv[0])
    return ap.parse_args(argv)


def build_table(pois: list) -> None:
    path = f"{W.DATA_DIR}/DT_POIs"
    W.ensure_directory(W.DATA_DIR)
    table = unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None
    if table is None:
        factory = unreal.DataTableFactory()
        factory.set_editor_property("struct", unreal.WolfPOIRow.static_struct())
        table = unreal.AssetToolsHelpers.get_asset_tools().create_asset("DT_POIs", W.DATA_DIR, unreal.DataTable, factory)
    rows = []
    for p in pois:
        rows.append({
            "Name": p["id"],
            "DisplayName": p["name"],
            "Latitude": p["lat"],
            "Longitude": p["lon"],
            "ElevationM": p["elevation_m"] if p.get("elevation_m") is not None else 0.0,
            "bHasElevation": p.get("elevation_m") is not None,
            "Area": p.get("area", ""),
            "Priority": int(p.get("priority", 3)),
            "SpawnYaw": float(p.get("spawn_yaw") or 0.0),
            "Aliases": p.get("aliases", []),
            "Notes": p.get("notes", ""),
            "AnchorLatitude": p.get("anchor_lat", p["lat"]),
            "AnchorLongitude": p.get("anchor_lon", p["lon"]),
            "Source": p.get("source", ""),
        })
    if not unreal.DataTableFunctionLibrary.fill_data_table_from_json_string(table, json.dumps(rows)):
        raise RuntimeError("DT_POIs import failed: check the Output Log for the field that did not match FWolfPOIRow")
    unreal.EditorAssetLibrary.save_loaded_asset(table)
    W.log(f"DT_POIs: {len(rows)} rows")


def place_markers(pois: list, only: list | None) -> None:
    W.delete_actors_of_class(unreal.WolfPOIMarker)
    placed = 0
    for p in pois:
        if only and p["id"] not in only:
            continue
        z = p.get("z_m")
        loc = W.enu_to_unreal(p["x_m"], p["y_m"], (z if z is not None else 0.0) + 1.0)
        m = W.spawn(unreal.WolfPOIMarker, loc, unreal.Rotator(0, 0, W.heading_to_yaw(p.get("spawn_yaw") or 0.0)),
                    label=f"POI_{p['id']}", folder="POIs")
        W.set_props(m, {"poi_id": p["id"], "snap_to_ground": True})
        placed += 1
        if p.get("source") != "osm":
            W.warn(f"{p['id']}: position is an estimate (source={p.get('source')}); run the pipeline with network access.")
    W.log(f"placed {placed} POI markers")


def main() -> None:
    args = parse_args()
    doc = W.load_processed("pois.json")
    if not doc:
        W.warn("data/processed/pois.json missing: run Tools/pipeline/build_all.py first.")
        return
    pois = doc["pois"]
    if not args.no_table:
        build_table(pois)
    place_markers(pois, VALIDATION_SET if args.validate else None)
    W.levels().save_current_level()
    if args.validate:
        W.log("Alignment check: each red beam should rise from the middle of its landmark on the Google mesh "
              "(Belltower, Brickyard, Talley, D. H. Hill, Free Expression Tunnel). Screenshot the five and compare.")


main()
