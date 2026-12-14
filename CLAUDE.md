# WolfpackCity — rules for Claude Code

## What this is
A third-person open-world exploration game set on the real NC State campus in Raleigh, NC.
Unreal Engine 5 (newest 5.x), C++ first. Full plan in PLAN.md. Work one phase at a time.

## Environment
- Windows 11, Visual Studio 2022, Unreal Engine at $env:UE_ROOT (ask if unset).
- Build: "$env:UE_ROOT/Engine/Build/BatchFiles/Build.bat" WolfpackCityEditor Win64 Development -Project="$PWD/WolfpackCity.uproject" -WaitMutex
- Editor Python, headless: "$env:UE_ROOT/Engine/Binaries/Win64/UnrealEditor-Cmd.exe" "$PWD/WolfpackCity.uproject" -run=pythonscript -script="<path>"
- Editor Python, interactive (preferred for level edits): Output Log, input box in Cmd mode: py "<full project path>/Tools/editor/<script>.py" (relative paths resolve from the engine folder)
- Data pipeline: Python 3.11+, venv in Tools/pipeline/.venv, deps in requirements.txt.
  Tests: Tools/pipeline/.venv/Scripts/python -m pytest Tools/pipeline/tests

## Hard rules
1. Never edit .uasset or .umap files directly. Change content only through C++, config, or Unreal Python scripts.
2. Never save, export, convert or cache Google Photorealistic 3D Tiles. They stream live through Cesium only.
3. Never commit tokens or keys. Cesium ion token lives in Config/Local/ (git-ignored). Content/CesiumSettings/ is git-ignored too because Cesium stores its token there.
4. Build after every C++ change and fix all errors and warnings before reporting done.
5. When a step needs the editor GUI, stop and give me numbered click-by-click instructions.
6. Prefer C++ classes with UPROPERTY(EditAnywhere) tuning values over Blueprint logic.
7. Every new system gets a console command to toggle or debug it (see Source/WolfpackCity/Debug/WolfConsoleCommands.cpp; 'wolfhelp' lists them).

## Conventions
- World origin: CesiumGeoreference at the Memorial Belltower. Unreal units are centimetres; pipeline outputs metres in local ENU (x east, y north, z up) and the importer converts (Unreal X = east, Y = -north, Z = up).
- Heights are WGS84 ellipsoidal (what Cesium uses). Lidar is NAVD88; the pipeline converts with config.GEOID_UNDULATION_M.
- C++ prefix: Wolf (AWolfCharacter, UWolfPOISubsystem). Folders mirror Source/WolfpackCity/*.
- Content paths: /Game/WolfpackCity/<Area>/. Asset prefixes: SM_, M_, MI_, T_, BP_, DT_, PCG_, L_.
- Data: raw downloads in data/raw (ignored); small processed files in data/processed (committed).
- Cesium is reached from C++ through reflection only (class/property names), so the module builds without Cesium headers.

## Definition of done for any task
- Compiles clean. - Acceptance criteria from PLAN.md met. - A short note added to docs/decisions.md.
- Tell me exactly what to click and what I should see to verify it.
