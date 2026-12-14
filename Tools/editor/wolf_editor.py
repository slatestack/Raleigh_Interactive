"""Shared helpers for Wolfpack City editor scripts (run inside the Unreal Editor).

Run any script from the editor: Window > Output Log, switch the input box from
"Cmd" to "Python", then:   py "Tools/editor/<script>.py" [args]
(Config/DefaultEditor.ini adds Tools/editor to the Python path.)
"""
from __future__ import annotations

import json
import os
import sys

import unreal

PROJECT_DIR = os.path.abspath(unreal.Paths.project_dir())
PROCESSED = os.path.join(PROJECT_DIR, "data", "processed")
PIPELINE = os.path.join(PROJECT_DIR, "Tools", "pipeline")
if PIPELINE not in sys.path:
    sys.path.insert(0, PIPELINE)

import config as pipeline_config  # noqa: E402  (Tools/pipeline/config.py, pure Python)

GOOGLE_PHOTOREALISTIC_ION_ASSET = 2275207
MAP_DIR = "/Game/WolfpackCity/Maps"
DATA_DIR = "/Game/WolfpackCity/Data"


def log(msg: str) -> None:
    unreal.log(f"[Wolf] {msg}")


def warn(msg: str) -> None:
    unreal.log_warning(f"[Wolf] {msg}")


def load_processed(name: str):
    path = os.path.join(PROCESSED, name)
    if not os.path.exists(path):
        return None
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def origin() -> dict:
    """World origin: data/processed/origin.json if the lidar step ran, else config.py."""
    o = load_processed("origin.json")
    if o:
        return {"lat": o["lat"], "lon": o["lon"], "height": o["height_ellipsoid_m"]}
    return {"lat": pipeline_config.ORIGIN_LAT, "lon": pipeline_config.ORIGIN_LON,
            "height": pipeline_config.ORIGIN_HEIGHT_DEFAULT}


def enu_to_unreal(x: float, y: float, z: float = 0.0) -> unreal.Vector:
    """Pipeline ENU metres -> Unreal cm (X east, Y south, Z up)."""
    return unreal.Vector(x * 100.0, -y * 100.0, (z or 0.0) * 100.0)


def heading_to_yaw(heading: float) -> float:
    return ((heading - 90.0) + 180.0) % 360.0 - 180.0


def actors() -> unreal.EditorActorSubsystem:
    return unreal.get_editor_subsystem(unreal.EditorActorSubsystem)


def levels() -> unreal.LevelEditorSubsystem:
    return unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)


def spawn(cls, location=None, rotation=None, label: str = None, folder: str = None):
    a = actors().spawn_actor_from_class(cls, location or unreal.Vector(0, 0, 0), rotation or unreal.Rotator(0, 0, 0))
    if a is None:
        raise RuntimeError(f"could not spawn {cls}")
    if label:
        a.set_actor_label(label)
    if folder:
        a.set_folder_path(folder)
    return a


def actors_of_class(cls) -> list:
    return [a for a in actors().get_all_level_actors() if isinstance(a, cls)]


def delete_actors_of_class(cls) -> int:
    found = actors_of_class(cls)
    for a in found:
        actors().destroy_actor(a)
    return len(found)


def set_props(obj, props: dict, required: bool = False) -> None:
    """set_editor_property for each key; warn (or raise) on names that do not exist."""
    for k, v in props.items():
        try:
            obj.set_editor_property(k, v)
        except Exception as exc:  # noqa: BLE001
            if required:
                raise
            warn(f"{obj.get_name()}: could not set {k} ({exc})")


def cesium_class(name: str):
    cls = getattr(unreal, name, None)
    if cls is None:
        raise RuntimeError(
            f"unreal.{name} not found: install and enable the Cesium for Unreal plugin (PLAN.md Phase 0), then restart the editor.")
    return cls


def ensure_directory(path: str) -> None:
    if not unreal.EditorAssetLibrary.does_directory_exist(path):
        unreal.EditorAssetLibrary.make_directory(path)
