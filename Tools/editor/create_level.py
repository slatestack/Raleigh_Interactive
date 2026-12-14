"""Phase 1: create L_NCState, the World Partition level that streams the real campus.

Creates (or rebuilds) /Game/WolfpackCity/Maps/L_NCState with:
  * CesiumGeoreference at the Memorial Belltower (origin.json / config.py)
  * Google Photorealistic 3D Tiles (Cesium ion asset 2275207) with physics meshes
  * Cesium SunSky (driven at runtime by UWolfEnvironmentSubsystem)
  * ExponentialHeightFog with volumetric fog
  * PlayerStart at the Belltower spawn point from pois.json
  * Optional Cesium DynamicPawn for flying around in the editor (not auto-possessed)

Run in the editor Python console:
    py "Tools/editor/create_level.py"
    py "Tools/editor/create_level.py" --rebuild      # delete and recreate the level

Before running: Cesium for Unreal enabled, and signed in to Cesium ion from the
Cesium panel (Window > Cesium). Google tiles stream live and are never saved.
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

LEVEL = f"{W.MAP_DIR}/L_NCState"


def parse_args():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rebuild", action="store_true")
    ap.add_argument("--no-dynamic-pawn", action="store_true")
    argv = sys.argv[1:]
    if len(argv) == 1 and " " in argv[0]:
        argv = shlex.split(argv[0])
    return ap.parse_args(argv)


def new_level(path: str, partitioned: bool) -> None:
    les = W.levels()
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        unreal.EditorAssetLibrary.delete_asset(path)
    W.ensure_directory(W.MAP_DIR)
    try:
        ok = les.new_level(path, partitioned)
    except TypeError:
        ok = les.new_level(path)
        if partitioned:
            W.warn("This engine's new_level() has no World Partition flag: convert with Tools > Convert Level.")
    if not ok:
        raise RuntimeError(f"could not create {path}")


def belltower_spawn():
    pois = W.load_processed("pois.json")
    if pois:
        for p in pois["pois"]:
            if p["id"] == "belltower":
                z = p.get("z_m") or 0.0
                return W.enu_to_unreal(p["x_m"], p["y_m"], z + 1.0), W.heading_to_yaw(p.get("spawn_yaw") or 0.0)
    # No pipeline data yet: 25 m south of the tower, facing north.
    return unreal.Vector(0, 2500, 200), -90.0


def not_spatially_loaded(actor) -> None:
    # Cesium actors must stay loaded in World Partition levels.
    try:
        actor.set_editor_property("is_spatially_loaded", False)
    except Exception:  # noqa: BLE001
        pass


def main() -> None:
    args = parse_args()
    les = W.levels()
    if args.rebuild or not unreal.EditorAssetLibrary.does_asset_exist(LEVEL):
        new_level(LEVEL, partitioned=True)
    else:
        les.load_level(LEVEL)

    Georef = W.cesium_class("CesiumGeoreference")
    Tileset = W.cesium_class("Cesium3DTileset")
    SunSky = W.cesium_class("CesiumSunSky")

    for cls in (Georef, Tileset, SunSky, unreal.PlayerStart, unreal.ExponentialHeightFog):
        W.delete_actors_of_class(cls)

    o = W.origin()
    W.log(f"origin {o['lat']:.6f}, {o['lon']:.6f}, h {o['height']:.2f} m (ellipsoid)")

    georef = W.spawn(Georef, label="CesiumGeoreference_Belltower", folder="Cesium")
    try:
        georef.set_origin_longitude_latitude_height(unreal.Vector(o["lon"], o["lat"], o["height"]))
    except Exception:  # noqa: BLE001 - older Cesium API
        W.set_props(georef, {"origin_latitude": o["lat"], "origin_longitude": o["lon"], "origin_height": o["height"]}, required=True)
    not_spatially_loaded(georef)

    tiles = W.spawn(Tileset, label="Google_Photorealistic_3D_Tiles", folder="Cesium")
    W.set_props(tiles, {
        "tileset_source": unreal.TilesetSource.FROM_CESIUM_ION,
        "ion_asset_id": W.GOOGLE_PHOTOREALISTIC_ION_ASSET,
        "create_physics_meshes": True,
        "maximum_simultaneous_tile_loads": 20,  # 40 on a strong PC (tilequality 16 40)
        "maximum_screen_space_error": 16.0,
        "show_credits_on_screen": True,  # Google attribution must be visible
    })
    try:
        tiles.set_editor_property("georeference", georef)
    except Exception:  # noqa: BLE001
        pass
    not_spatially_loaded(tiles)

    sky = W.spawn(SunSky, label="CesiumSunSky", folder="Cesium")
    W.set_props(sky, {"solar_time": 16.5, "time_zone": -5.0, "use_daylight_saving_time": True})
    not_spatially_loaded(sky)

    fog = W.spawn(unreal.ExponentialHeightFog, label="HeightFog", folder="Environment")
    comp = fog.get_component_by_class(unreal.ExponentialHeightFogComponent)
    if comp:
        W.set_props(comp, {"fog_density": 0.004, "volumetric_fog": True})
    not_spatially_loaded(fog)

    loc, yaw = belltower_spawn()
    start = W.spawn(unreal.PlayerStart, loc, unreal.Rotator(0, 0, yaw), label="PlayerStart_Belltower", folder="Gameplay")
    not_spatially_loaded(start)

    if not args.no_dynamic_pawn:
        pawn_cls = unreal.EditorAssetLibrary.load_blueprint_class("/CesiumForUnreal/DynamicPawn.DynamicPawn")
        if pawn_cls:
            W.delete_actors_of_class(pawn_cls)  # re-running the script must not stack copies
            pawn = W.spawn(pawn_cls, loc + unreal.Vector(0, 0, 30000), unreal.Rotator(0, -30, yaw), label="DynamicPawn_Flying", folder="Cesium")  # Rotator(roll, pitch, yaw)
            W.set_props(pawn, {"auto_possess_player": unreal.AutoReceiveInput.DISABLED})
            not_spatially_loaded(pawn)
        else:
            W.warn("Cesium DynamicPawn not found; skipping (the 'fly' command covers flying).")

    # Cesium recommends turning World Bounds Checks off (large coordinates near the globe).
    try:
        world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
        world.get_world_settings().set_editor_property("enable_world_bounds_checks", False)
    except Exception as e:  # noqa: BLE001
        W.warn(f"could not turn off World Bounds Checks: {e}")

    les.save_current_level()
    W.log(f"{LEVEL} ready. Press Play: you spawn at the Belltower once the tiles under you stream in.")


main()
