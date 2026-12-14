# Wolfpack City: NC State open-world build plan

Dec 14, 2026 · kenan

> **Implementation status (keep this section current after every phase)**
>
> | Phase | Code | Verified in editor |
> |---|---|---|
> | 0 Setup | Repo, `.uproject`, configs, build targets, checklist (`docs/setup_checklist.md`) | ☐ builds on Windows |
> | 1 Walk on the real campus | `create_level.py`, Cesium settings, ground-snapping spawn, `tp` / `fly` / `walk` | ☐ |
> | 2 GTA-style player | `AWolfCharacter`, `AWolfPlayerController`, `UWolfMovementSettings`, HUD (minimap, compass, location), `L_Test_Movement` | ☐ (Game Animation Sample still to migrate) |
> | 3 Data pipeline | `fetch_osm.py`, `build_geojson.py`, `fetch_lidar.py`, `build_all.py`, `import_roads.py`, `spawn_pois.py`, DT_POIs | ☐ (pipeline unit-tested; live download not yet run) |
> | 4 Hero zone | not started (needs go-ahead and Fab assets, see `docs/assets.md`) | |
> | 5 Atmosphere | groundwork: real-sun time of day, weather presets, night lights, chime hook (`UWolfEnvironmentSubsystem`) | |
> | 6–8 | groundwork: photo mode, save/restore position, attribution line, `perf` | |
>
> The C++ was written without access to an Unreal toolchain. First task of the next session:
> build, fix every error and warning, then walk through "Verifying Phases 1–3" below.

---

## Reality check and scope

The plan builds a walkable NC State campus in Unreal Engine 5 by streaming Google's photorealistic 3D city mesh as the base world, then hand-upgrading a small "hero zone" around the Brickyard and Belltower to near-GTA quality.

GTA V took a team of roughly a thousand people about five years. One person plus Claude Code cannot hand-model every building on campus. The shortcut is real-world data: Google already scanned every NC State building in 3D, and Cesium for Unreal streams that scan straight into the engine. Claude Code then writes the game systems, data pipelines and editor automation around it.

What v1 delivers:
- The full NC State main campus and Centennial Campus as a photoreal, georeferenced world you can walk anywhere in.
- A third-person character with GTA-style movement, camera, sprint and jump.
- A hero zone (Brickyard, Memorial Belltower, Talley Student Union, Hillsborough Street strip) rebuilt with clean, game-quality geometry that holds up at street level.
- Time of day, weather, a minimap and fast travel between landmarks.

What v1 does not include: missions, combat, driving (planned for a later phase), multiplayer, or the rest of Raleigh beyond a photoreal backdrop.

Known limit: Google's mesh looks stunning from rooftop height and above, but goes soft and "melted" at eye level. That is why the hero zone exists, and why it grows over time.

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| Engine | Unreal Engine 5.7 or newest 5.x | Lumen GI, Nanite, MegaLights, World Partition; PCG and Substrate production-ready as of 5.7 |
| Language | C++ for gameplay systems, Unreal Python for editor automation, Blueprints only for tuning | Claude Code can write and build C++ and Python from the terminal; it cannot click in the editor |
| Base world | Cesium for Unreal + Google Photorealistic 3D Tiles via Cesium ion | Every NC State building, tree and road, textured from aerial imagery, streamed at runtime |
| Street data | OpenStreetMap (Overpass export) | Road centerlines, sidewalks, building footprints and heights, trees, benches, names |
| Terrain | NC statewide lidar / USGS 3DEP 1 m DEM | Accurate ground under the hero zone for clean collision |
| Character | Epic's Game Animation Sample (motion matching) on the Third Person template | Fluid, weighty locomotion closest to GTA's feel out of the box |
| Hero assets | Fab / Quixel Megascans, PCG graphs, Procedural Vegetation Editor | Photoreal brick, concrete, grass and trees that match NC State's red-brick look |
| Crowds, traffic (later) | Mass Entity + ZoneGraph (City Sample pattern) | Thousands of cheap agents |
| Source control | Git + Git LFS | .uasset and .umap are binary |

Lightweight alternative, not recommended for this goal: Three.js with 3DTilesRendererJS runs in a browser and is easier for Claude Code to drive end to end, but it will not look like GTA.

## Architecture

Google tiles stream straight in; OSM and lidar go through the pipeline.

```
Data sources              Built by Claude Code                Unreal world
------------              --------------------                ------------
Google 3D Tiles  ──── streamed live, never stored ────────▶  Layer 1: Google tiles (backdrop, far detail)
OpenStreetMap ──┐
                ├──▶ Python pipeline ──▶ Editor scripts ──▶  Layer 2: Hero zones (lidar landscape, OSM roads,
NC lidar DEM ───┘    (Tools/pipeline)    (Tools/editor)                PCG, Nanite hero meshes)
Fab / Megascans ───────────────────────▶                     Layer 3: Systems (sky, weather, crowds)
                                                                        │ you explore it
                                                                        ▼
                                                             AWolfCharacter (camera, HUD, minimap)
```

Google's mesh never touches the pipeline: it streams into Layer 1 at runtime. OSM, lidar and Fab assets are processed by code Claude Code writes, then built into the hero zones by editor scripts.

## Who does what

| Task | You | Claude Code |
|---|---|---|
| Install Unreal Engine, Visual Studio 2022 (C++ game workload), Git LFS | Yes | Writes the checklist (`docs/setup_checklist.md`) |
| Create Cesium ion account, sign in from the Cesium panel | Yes | No |
| Enable plugins, open levels, press Play, judge the look | Yes | No |
| Download Fab / Megascans assets | Yes | Lists exactly which ones (`docs/assets.md`) |
| C++ gameplay classes, build via UnrealBuildTool | No | Yes |
| Config files (DefaultEngine.ini, DefaultGame.ini, DefaultInput.ini) | No | Yes |
| Python data pipeline (OSM, lidar to game-ready data) | Runs one download command | Yes |
| Unreal Python editor scripts (spawn splines, PCG volumes, POI actors) | Runs them from the editor Python console | Writes them |
| Performance captures (stat unit, Unreal Insights) | Captures and pastes results | Reads and fixes |

**Hardware.** Windows 10/11 PC. Minimum: RTX 3070 class GPU, 32 GB RAM, 8-core CPU. Recommended: RTX 4080 class or better, 64 GB RAM. Budget 250 GB of free SSD for the engine, project and caches.

**Accounts.** Epic Games (engine, Fab), Cesium ion (free tier covers personal projects; check current quotas), GitHub. A direct Google Maps Platform key is optional; Cesium ion proxies Google's tiles.

## Repo structure

One Git repo holds the Unreal project, the data pipeline and the docs, so Claude Code sees everything from the root.

```
WolfpackCity/
├── CLAUDE.md                     # rules for Claude Code
├── PLAN.md                       # this document
├── .gitattributes                # LFS for *.uasset *.umap *.fbx *.png *.exr *.tif
├── .gitignore                    # Binaries/ Intermediate/ Saved/ DerivedDataCache/ data/raw/
├── WolfpackCity.uproject
├── Config/
│   ├── DefaultEngine.ini         # renderer, Lumen, Nanite, HTTP connections for Cesium
│   ├── DefaultGame.ini           # WolfProjectSettings: origin, spawn POI, data paths
│   ├── DefaultInput.ini          # Enhanced Input defaults (bindings are built in C++)
│   ├── DefaultEditor.ini         # adds Tools/editor to the editor's Python path
│   └── Local/                    # git-ignored secrets
├── Source/WolfpackCity/
│   ├── Core/                     # GameMode, GameInstance, save system, project settings
│   ├── Player/                   # Character, camera rig, input, movement settings
│   ├── World/                    # Georeference helpers, POI registry, minimap data, road splines, markers
│   ├── Environment/              # Time of day (real sun), weather controller
│   ├── UI/                       # HUD, minimap, fast-travel map (Canvas, C++)
│   └── Debug/                    # Console commands, cheat manager, perf
├── Content/WolfpackCity/
│   ├── Maps/                     # L_NCState (World Partition), L_Test_Movement
│   └── Characters/ Environment/ HeroZone/ PCG/ UI/ Audio/ Data/
├── Tools/
│   ├── pipeline/                 # Python: fetch_osm.py, fetch_lidar.py, build_geojson.py, build_all.py
│   └── editor/                   # Unreal Python: create_level.py, import_roads.py, spawn_pois.py
├── data/
│   ├── raw/                      # git-ignored downloads
│   └── processed/                # small GeoJSON / JSON committed to git
└── docs/                         # setup checklist, asset register, decisions log
```

## Build phases

Nine phases, each ending in something you can play. Do not start a phase until the previous one meets its acceptance criteria.

### Phase 0: Setup (you, about one evening)
1. Install the newest Unreal Engine 5.x, Visual Studio 2022 with "Game development with C++", Git and Git LFS.
2. ~~Create a C++ Third Person project named WolfpackCity.~~ The project is this repo: generate VS files from `WolfpackCity.uproject` and add the Third Person content pack for the mannequin (`docs/setup_checklist.md`).
3. Install Cesium for Unreal from Fab, enable it, sign in to Cesium ion from the Cesium panel.
4. Install Claude Code, open it in the project root, and add CLAUDE.md and PLAN.md.

Done when: the empty project builds from the command line and opens in the editor.

### Phase 1: Walk on the real campus (MVP)
1. Level L_NCState with CesiumGeoreference origin at the Memorial Belltower (about 35.7863 N, 78.6638 W; verify in OSM).
2. Add Google Photorealistic 3D Tiles, Cesium SunSky and a DynamicPawn for flying.
3. Spawn the Third Person character on the tiles with physics meshes enabled.
4. Add `HttpMaxConnectionsPerServer=40` and the Cesium streaming settings to DefaultEngine.ini.
5. Debug commands: `tp belltower`, `tp hunt`, `fly`, `walk`.

Done when: you can spawn at the Belltower, walk down Hillsborough Street to the Brickyard without falling through, and buildings stream in within 5 seconds.

### Phase 2: GTA-style player
1. Migrate Epic's Game Animation Sample (motion matching) character into the project.
2. C++ `AWolfCharacter`: walk, jog, sprint (Shift), crouch, jump, vault over low walls.
3. Camera rig: spring-arm third person with lag, shoulder swap, sprint FOV kick, collision probe.
4. Enhanced Input for keyboard/mouse and gamepad.
5. HUD: minimap (top-down render target or OSM-drawn map), compass, location name of current building.

Done when: movement feels smooth on gamepad and keyboard, camera never clips through walls, minimap tracks position correctly.

### Phase 3: Data pipeline
1. `fetch_osm.py`: Overpass query for the NC State bounding box (main + Centennial). Save raw JSON.
2. `build_geojson.py`: roads, footways, buildings (with `height` / `building:levels`), trees, benches, lamps, bus stops, POI names. Convert WGS84 to local ENU metres around the Belltower origin.
3. `fetch_lidar.py`: download the DEM tiles that cover the hero zone; crop and export a 16-bit heightmap.
4. Editor scripts: import road and path centerlines as splines, spawn POI marker actors, write a POI DataTable.

Done when: one command regenerates data/processed from scratch, and the splines line up with the Google mesh within 1 m.

### Phase 4: Hero zone
1. Define the hero zone polygon: Brickyard, Belltower, Talley Student Union, D. H. Hill Jr. Library frontage, Free Expression Tunnel, Hillsborough Street from Pullen Road to Oberlin Road.
2. Clip the Google tiles inside the polygon with a Cesium cartographic polygon.
3. Landscape from the lidar heightmap; roads, sidewalks and brick paths from OSM splines (PCG spline meshers).
4. Building shells from OSM footprints, then hand-refined hero meshes for the Belltower and Talley (Nanite, Substrate brick materials).
5. PCG scatter: trees by OSM species tags where present, grass, benches, bike racks, lamps, bins, signage.

Done when: a street-level screenshot of the Brickyard reads as a game, not a scan, and the seam to Google tiles is hidden by buildings or foliage.

### Phase 5: Atmosphere
1. Time of day tied to real sun position for Raleigh, with a speed multiplier.
2. Weather: clear, overcast, rain (wet materials, puddles, Niagara rain), fog. Optional Ultra Dynamic Sky.
3. Night: street lights from OSM lamp positions using MegaLights, emissive windows.
4. Post-process: filmic tonemapping, mild bloom, lens flare, auto exposure tuned for Carolina sun.
5. Ambient audio: birds, wind, distant traffic, Belltower chimes on the hour.

Done when: a sunset clip from the Brickyard looks good enough to post.

### Phase 6: Life
1. Mass Entity crowds walking OSM footways, denser near Talley and the Brickyard.
2. Mass traffic on Hillsborough Street and Dan Allen Drive.
3. Wolfline bus on a real route, stopping at OSM bus stops.

Done when: 300 pedestrians and 50 cars run at target frame rate.

### Phase 7: Expansion
1. Second hero zone: Centennial Campus (Hunt Library, Lake Raleigh).
2. Third: Reynolds Coliseum, Carmichael, Wolf Village.
3. Downtown Raleigh skyline as a Google-tile backdrop, then hero blocks on Fayetteville Street.
4. Vehicles (Chaos Vehicles) once roads are clean.

### Phase 8: Package and polish
1. Main menu, settings (DLSS/FSR, quality presets, FOV), save last position.
2. Packaged Windows build, smoke-tested on a second PC.
3. Attribution screen and on-screen credits (see Licensing).

## Landmark registry

These landmarks drive fast travel, the minimap labels and the order of hero-zone upgrades. Claude Code pulls exact coordinates and footprints from OSM, not from this table (registry file: `Tools/pipeline/landmarks.json`).

| Landmark | Area | Hero priority | Notes |
|---|---|---|---|
| Memorial Belltower | North Campus / Hillsborough St | 1 | World origin; hand-built Nanite mesh, chimes audio |
| The Brickyard | Central Campus | 1 | Huge open brick plaza; the signature walkable space |
| Talley Student Union | Central Campus | 1 | Busy crowd hub, wolf statues nearby |
| D. H. Hill Jr. Library | Central Campus | 1 | Faces the Brickyard |
| Free Expression Tunnel | Under the rail line, North to Central | 1 | Painted walls; use decals that change over time |
| Hillsborough Street strip | North edge | 1 | Shops, traffic, crosswalks |
| Court of North Carolina | North Campus | 2 | Lawn quad lined with old brick halls |
| Holladay Hall and 1911 Building | North Campus | 2 | Oldest buildings on campus |
| Reynolds Coliseum and Carmichael Gym | Central Campus | 2 | Sports cluster |
| Doak Field | West Campus | 3 | Baseball stadium |
| James B. Hunt Jr. Library | Centennial Campus | 2 | Modern landmark; first Phase 7 hero zone |
| Lake Raleigh | Centennial Campus | 3 | Water shader, trail |
| Engineering buildings, Oval | Centennial Campus | 3 | |
| Wolf Village | South Campus | 3 | Student apartments |
| Carter-Finley Stadium | West of main campus | 3 | Google tiles only in v1 |
| JC Raulston Arboretum | West of main campus | 3 | Vegetation showcase later |
| Pullen Park | East edge | 3 | Backdrop in v1 |

Data format: `data/processed/pois.json` with `id`, `name`, `lat`, `lon`, `elevation_m`, `area`, `priority`, `spawn_yaw` (plus `aliases`, `notes`, `anchor_lat/lon`, `x_m/y_m/z_m`, `source`), and an Unreal DataTable `DT_POIs` generated from it by `Tools/editor/spawn_pois.py`.
`lat/lon` is the spawn spot (on a path next to the landmark), `anchor_lat/lon` the landmark itself, `elevation_m` WGS84 ellipsoidal (null = snap to ground at runtime), `spawn_yaw` a compass heading.

## Graphics spec

The GTA look comes from four things: global illumination, dense street-level detail, wet and weathered materials, and a filmic grade. Every setting below serves one of them.

| Area | Setting |
|---|---|
| Global illumination | Lumen, hardware ray tracing on when supported, software fallback; Lumen reflections |
| Geometry | Nanite on every hero mesh and Megascans asset; Nanite foliage from the Procedural Vegetation Editor |
| Lights | MegaLights for street lamps and windows; one directional sun from Cesium SunSky |
| Shadows | Virtual Shadow Maps |
| Materials | Substrate; a master brick, concrete, asphalt and glass set with a global wetness parameter (`MPC_Weather.Wetness`, driven by `UWolfEnvironmentSubsystem`) |
| Sky | Volumetric clouds, sky atmosphere, height fog with volumetric fog |
| Upscaling | TSR by default; DLSS and FSR plugins as options |
| Post-process | ACES filmic tonemapper, mild bloom, subtle chromatic aberration off by default, vignette 0.2, a LUT graded warm in the day and teal at night |
| Street detail | Decals for cracks, gum, leaves, paint; PCG litter and leaf piles by season |
| Google tiles | Maximum screen-space error tuned per quality preset (`tilequality`); tiles hidden inside hero zones |

Art direction rule: NC State is red brick, oak and magnolia trees, and wide concrete walks. Every new material is checked against reference photos you take on campus.

## Player controller spec

The character is a C++ `AWolfCharacter` driving the Game Animation Sample's motion-matching anim blueprint, with all tuning values exposed to a data asset (`UWolfMovementSettings`).

| Action | Keyboard / mouse | Gamepad | Tuning |
|---|---|---|---|
| Move | WASD | Left stick | Walk 1.6 m/s, jog 3.5 m/s (stick below half = walk; Left Alt / D-pad down toggles walk) |
| Sprint | Shift (hold) | L3 or LB (hold) | 6.5 m/s, stamina optional |
| Jump / vault | Space | A | Vault obstacles 0.5 to 1.2 m high |
| Crouch | C | B | 1.2 m/s |
| Camera | Mouse | Right stick | Arm 3.2 m, lag 10, sprint FOV +8 |
| Shoulder swap | Q | R3 | Blend 0.25 s |
| Interact | E | X | Read plaques, enter fast travel |
| Map | M | View | Full-screen campus map with fast travel |
| Photo mode | P | D-pad up | Free camera, time of day, weather |

Rules: capsule radius 34 cm, height 180 cm; step-up 45 cm for curbs; walkable slope 46 degrees; fall-through guard that teleports the player back to the last safe position if they drop below the terrain.

## Performance budgets

Target 60 fps at 1440p on the recommended PC (RTX 4080 class) with TSR at 67% screen percentage, and 30 fps at 1080p on the minimum PC.

| Budget | Recommended PC | Minimum PC |
|---|---|---|
| Frame time | 16.6 ms | 33.3 ms |
| GPU memory | 12 GB | 7 GB |
| Google tile requests in flight | 40 | 20 |
| Visible pedestrians / cars | 300 / 50 | 120 / 20 |
| Shader compile on first run | Under 10 min, with a progress screen | Same |

The `perf [seconds]` console command prints frame, game, draw and GPU times plus Cesium tiles loaded (and copies them to the clipboard), so you can paste the numbers back into the chat.

## Licensing rules

As a personal project this is fine; publishing or selling it needs the checks below first.
- **Google 3D tiles must stream live.** Google's Map Tiles API policies bar unauthorized caching, extracting the data and offline use, and require visible attribution. Claude Code must never write code that saves, exports or converts Google meshes into project assets. Keep the Cesium credits overlay on screen.
- **OpenStreetMap is ODbL.** Credit "© OpenStreetMap contributors" in the credits screen (already on the HUD).
- **Lidar / 3DEP** is public domain; credit the source anyway.
- **NC State names, logos and the Wolfpack marks are trademarks.** Fine for a private build. Do not use official logos in a public release without the university's trademark licensing office.
- **Fab / Megascans assets** follow their own license; keep a record of every asset used in `docs/assets.md`.
- **Unreal Engine EULA** applies to any release; read the current royalty terms before selling.
- **API keys** (Cesium ion token) live in a git-ignored local config, never in the repo.

## Verifying Phases 1–3

Paths given to `py` resolve from the engine folder, so use the full path, e.g. `py "C:/Users/<you>/Raleigh_Interactive/Tools/editor/create_level.py"`.

### Build (Phase 0)
1. Follow `docs/setup_checklist.md`, then run the build command from CLAUDE.md. Expect `Result: Succeeded`.
2. Open `WolfpackCity.uproject`. Project Settings > Game > **Wolfpack City** shows the origin and data paths.

### Phase 1
1. **Window > Output Log**; in the input box at the bottom (left drop-down on **Cmd**) type `py "Tools/editor/create_level.py"` and press Enter. Expect `[Wolf] /Game/WolfpackCity/Maps/L_NCState ready.`
2. In the Outliner, **Cesium** folder: `CesiumGeoreference_Belltower`, `Google_Photorealistic_3D_Tiles`, `CesiumSunSky`. The viewport shows campus; if it is black, check Window > Cesium shows you signed in.
3. Press **Play**. The HUD says "loading ground..." for a few seconds, then you stand south of the Belltower facing it.
4. Open the console (`~`): `tp brickyard`, `tp hunt`, `fly`, `walk`, `perf 5`. Paste the `perf` output into the chat.
5. Walk north-west along Hillsborough Street to the Brickyard. If you ever fall through, you reappear where you last stood (the toast says so).

### Phase 2
1. Migrate the Game Animation Sample: open the sample project, right-click `Blueprints/CBP_SandboxCharacter` > Asset Actions > **Migrate** into this project's Content.
2. Content Browser > `/Game/WolfpackCity/Characters` > right-click > Blueprint Class > search **WolfCharacter** > name it `BP_WolfCharacter`. In it set Mesh to the sample's character mesh and Anim Class to its motion-matching AnimBP. (The sample AnimBP reads its own character interface; wiring it to AWolfCharacter is the Phase 2 session's first task.)
3. Optional: right-click > Miscellaneous > Data Asset > **WolfMovementSettings** > `DA_WolfMovement`, assign it to `BP_WolfCharacter` > Movement Settings, and tune there.
4. `py "Tools/editor/create_test_level.py"`, open `L_Test_Movement`, Play: step up the 15–45 cm curbs (not the 50 cm one), vault the 60–120 cm boxes (not 140), mantle the ledge, walk up the 30° and 46° ramps (not 50°), squeeze the camera through the corridor, walk off the floor edge.
5. Minimap (bottom left) rotates with the camera; compass at the top; building name under the minimap.

### Phase 3
1. In a terminal: `Tools/pipeline/.venv/Scripts/python Tools/pipeline/build_all.py`. Expect counts of roads/buildings and a line per landmark with `osm` (not `fallback`).
2. Open `L_NCState`, then `py "Tools/editor/import_roads.py"` and `py "Tools/editor/spawn_pois.py --validate"`.
3. In the viewport, red/yellow splines should lie on the Google streets and paths; each red beam should rise from its landmark. Screenshot Belltower, Brickyard, Talley, D. H. Hill, the Tunnel.
4. Play: `showroads 1`, `showpois 1`, `whereami` at a known curb; `pois` lists every landmark as `osm`.

## CLAUDE.md for the repo root

See `CLAUDE.md` (kept in sync with this plan).

## Kickoff prompts for Claude Code

Paste one prompt per session. Each points Claude Code at the plan instead of re-explaining the project.

**Phase 0 to 1** — Read CLAUDE.md and PLAN.md. We are starting Phase 1. First check that the project builds from the command line. Then: add Cesium settings to DefaultEngine.ini, write an Unreal Python script that creates L_NCState with a CesiumGeoreference at the Belltower, Google Photorealistic 3D Tiles, Cesium SunSky and a PlayerStart, and add tp/fly/walk console commands in C++. Tell me exactly what to click to verify.

**Phase 2** — Phase 2 from PLAN.md. I have migrated the Game Animation Sample into Content/. Build AWolfCharacter and the camera rig in C++ using the Player controller spec table. Expose all tuning in a UWolfMovementSettings data asset. Then build the minimap and compass HUD.

**Phase 3** — Phase 3 from PLAN.md. Build the Tools/pipeline scripts and the Tools/editor import scripts. Use the bounding box that covers NC State main campus and Centennial Campus. Output pois.json in the format in the Landmark registry section. Validate alignment by spawning debug markers at five landmarks.

**Phase 4 onward** — Phase <N> from PLAN.md. Before writing code, list the steps, which ones need me in the editor, and which Fab assets I should download. Wait for my go-ahead, then implement.

Tip: after each phase, ask Claude Code to update PLAN.md with what changed and what it learned, so the next session starts with current facts.

## Risks and fallbacks

| Risk | Likelihood | Fallback |
|---|---|---|
| Google mesh looks melted at eye level | Certain | Grow hero zones; push camera height up slightly; fog and foliage hide distance |
| Player falls through or snags on tile collision | High | Invisible collision proxies from OSM footprints and lidar ground; fall-through guard (built: ground-snapping spawn + `fallguard`) |
| Google tile quota or cost rises | Medium | Watch Cesium ion usage; cap screen-space error (`tilequality`); fall back to OSM-generated buildings with Cesium World Terrain |
| Claude Code cannot see the editor | Certain | Python editor scripts, screenshots you paste in, click-by-click instructions in every reply |
| Hero-zone art takes far longer than code | High | Megascans plus PCG first; hand-model only the Belltower and Talley |
| Seam between hero zone and Google tiles | High | Place clip edges along streets, behind buildings or tree lines |
| Engine update breaks Cesium plugin | Medium | Pin the engine version per phase; upgrade only between phases |

Sources: Cesium for Unreal tutorial, Map Tiles API usage and billing, Map Tiles API policies, Unreal Engine 5.7 announcement, cesium-unreal releases.
