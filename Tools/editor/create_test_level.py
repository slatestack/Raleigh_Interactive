"""Phase 2: build L_Test_Movement, a small gym for tuning AWolfCharacter.

Obstacles match the Player controller spec so each rule can be checked by eye:
  * curbs 15 / 30 / 45 cm (step up) and 50 cm (must not step)
  * vault boxes 60 / 90 / 120 cm high, 30 cm deep (vault over); 140 cm (too tall)
  * a 100 cm ledge, 3 m deep (mantle onto)
  * ramps at 30 / 46 / 50 degrees (walkable limit 46)
  * a 1.6 m wide corridor and a wall corner for the camera collision probe
  * the floor's edge, to exercise the fall-through guard

    py "Tools/editor/create_test_level.py"
"""
from __future__ import annotations

import math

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

LEVEL = f"{W.MAP_DIR}/L_Test_Movement"
CUBE = "/Engine/BasicShapes/Cube.Cube"  # 100 cm cube, pivot at centre


def box(mesh, label, x, y, w, d, h, z0=0.0, yaw=0.0, pitch=0.0, folder="Obstacles"):
    """A box whose bottom sits at z0 (cm)."""
    a = W.spawn(unreal.StaticMeshActor, unreal.Vector(x, y, z0 + h / 2.0), unreal.Rotator(0, pitch, yaw), label=label, folder=folder)
    smc = a.static_mesh_component
    smc.set_static_mesh(mesh)
    a.set_actor_scale3d(unreal.Vector(w / 100.0, d / 100.0, h / 100.0))
    return a


def label_text(text, x, y, z=260.0):
    t = W.spawn(unreal.TextRenderActor, unreal.Vector(x, y, z), unreal.Rotator(0, 0, 180), label=f"Label_{text}", folder="Labels")
    comp = t.text_render
    comp.set_text(text)
    comp.set_world_size(40.0)
    comp.set_horizontal_alignment(unreal.HorizTextAligment.EHTA_CENTER)
    return t


def main() -> None:
    if unreal.EditorAssetLibrary.does_asset_exist(LEVEL):
        unreal.EditorAssetLibrary.delete_asset(LEVEL)
    W.ensure_directory(W.MAP_DIR)
    W.levels().new_level(LEVEL)
    mesh = unreal.EditorAssetLibrary.load_asset(CUBE)

    # Lighting.
    sun = W.spawn(unreal.DirectionalLight, unreal.Vector(0, 0, 1000), unreal.Rotator(0, -40, 30), label="Sun", folder="Lighting")
    sun.light_component.set_editor_property("atmosphere_sun_light", True)
    W.spawn(unreal.SkyAtmosphere, label="SkyAtmosphere", folder="Lighting")
    sky = W.spawn(unreal.SkyLight, label="SkyLight", folder="Lighting")
    sky.light_component.set_editor_property("real_time_capture", True)
    W.spawn(unreal.ExponentialHeightFog, label="Fog", folder="Lighting")

    # Floor 60 x 60 m, top at z = 0.
    box(mesh, "Floor", 0, 0, 6000, 6000, 20, z0=-20, folder="Floor")

    # Curbs along +X at y = -1500.
    for i, h in enumerate([15, 30, 45, 50]):
        x = -1500 + i * 600
        box(mesh, f"Curb_{h}cm", x, -1500, 300, 200, h)
        label_text(f"curb {h} cm" + (" (no step)" if h > 45 else ""), x, -1700)

    # Vault boxes at y = -500.
    for i, h in enumerate([60, 90, 120, 140]):
        x = -1500 + i * 600
        box(mesh, f"Vault_{h}cm", x, -500, 400, 30, h)
        label_text(f"vault {h} cm" + (" (too tall)" if h > 120 else ""), x, -700)

    # Mantle ledge.
    box(mesh, "Ledge_100cm", 1500, -500, 400, 300, 100)
    label_text("mantle 100 cm", 1500, -800)

    # Ramps at y = 600: a box rotated around Y (pitch) so the top surface slopes.
    for i, deg in enumerate([30, 46, 50]):
        x = -1500 + i * 900
        length = 600.0
        rise = math.sin(math.radians(deg)) * length / 2
        box(mesh, f"Ramp_{deg}deg", x, 600, length, 300, 20, z0=rise - 10, pitch=deg)
        label_text(f"ramp {deg} deg" + (" (limit)" if deg == 46 else " (too steep)" if deg > 46 else ""), x, 380)

    # Camera tests: corridor and corner.
    box(mesh, "Corridor_L", 1500, 1500, 1200, 30, 300)
    box(mesh, "Corridor_R", 1500, 1660, 1200, 30, 300)
    box(mesh, "Corridor_Roof", 1500, 1580, 1200, 190, 20, z0=260)
    label_text("corridor 1.6 m", 1500, 1300, 340)
    box(mesh, "Corner_A", -1200, 1800, 800, 30, 400)
    box(mesh, "Corner_B", -1585, 1415, 30, 800, 400)

    # Fall-through guard: walk off the floor's edge; you should reappear on the floor.
    label_text("edge: fall guard test >", 2700, 2700)

    W.spawn(unreal.PlayerStart, unreal.Vector(0, -2500, 120), unreal.Rotator(0, 0, 90), label="PlayerStart", folder="Gameplay")
    W.levels().save_current_level()
    W.log(f"{LEVEL} ready.")


main()
