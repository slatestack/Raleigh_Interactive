# Wolfpack City

A third-person open-world exploration game set on the real NC State campus in Raleigh, NC,
built in Unreal Engine 5 on top of Google Photorealistic 3D Tiles (streamed live through
Cesium for Unreal), OpenStreetMap and USGS lidar.

- **PLAN.md** — the build plan, phase status and click-by-click verification steps.
- **CLAUDE.md** — rules for Claude Code sessions in this repo.
- **docs/setup_checklist.md** — Phase 0: what to install before the first build.
- **docs/decisions.md** — what was decided and why, newest first.
- **docs/assets.md** — third-party asset and data licence register.

## Layout

| Path | What |
|---|---|
| `Source/WolfpackCity/` | C++ game module: Core, Player, World, Environment, UI, Debug |
| `Config/` | Engine, game and input settings (Cesium HTTP, Lumen/Nanite/VSM, origin) |
| `Tools/pipeline/` | Python: OSM + lidar -> `data/processed` (`build_all.py`), with tests |
| `Tools/editor/` | Unreal Python: build levels, import splines, POIs and DT_POIs |
| `data/processed/` | Game-ready GeoJSON/JSON (committed). `pois.json` is a fallback until the pipeline runs |

## Quick start

```powershell
Tools/pipeline/.venv/Scripts/python Tools/pipeline/build_all.py
& "$env:UE_ROOT/Engine/Build/BatchFiles/Build.bat" WolfpackCityEditor Win64 Development -Project="$PWD/WolfpackCity.uproject" -WaitMutex
```

Then in the editor's Python console: `py "Tools/editor/create_level.py"` and press Play.
In game, `wolfhelp` lists the console commands (`tp belltower`, `fly`, `walk`, `perf`, ...).

Map data © OpenStreetMap contributors (ODbL). Elevation: USGS 3DEP. Google tiles via Cesium ion,
subject to Google's Map Tiles API policies (stream only, attribution on screen).
Personal project; not affiliated with or endorsed by NC State University.
