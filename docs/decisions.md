# Decisions log

Newest first. One short entry per task: what changed, why, and anything the next session must know.

## 2026-12-15 — Trains, music, performance engine sound, more trees, multi-floor buildings

- trains.js: the main line is the longest route through the rail network, about 3.3 km. A
  train runs end to end, alternating direction, with a 35-75 s gap. Every third train is
  passenger (locomotive, three coaches, cab car); the rest are freight (two locomotives and
  9-15 boxcars, hoppers, tank cars and container flats). Each vehicle type is one merged mesh.
  It runs at 19 m/s on the embankment heights.
- Level crossings: every place a road (w >= 4 m) crosses the main line, 5 in all, gets two
  masts. Each has crossbucks, alternating red lights and a gate arm. They activate 380 m
  before the train arrives and stay on until the tail has cleared. Traffic stops at lowered
  gates, using obstacle points along the track. Your car bumps off train cars, and on foot you
  are pushed clear.
- audio.js rewritten:
  - Compressor plus a convolution reverb.
  - Generative music, on by default (K or menu): D-major pads with a pentatonic melody and
    echo by day, B minor at night; quieter indoors and in the car.
  - Car engine: V8 firing-rate harmonics through a waveshaper, five gears with shift cuts,
    intake roar, turbo whistle and blow-off, crackle on lift-off, rev limiter, tyre squeal,
    and a starter crank before the engine catches.
  - Bus: diesel, air brakes on stopping, door chime.
  - Trains: rumble, diesel drone, click-clack, a five-chime horn (long, long, short, long)
    before each crossing, and crossing bells.
  - Other: leaves rustle, city hum, two birds, indoor HVAC and step echo, and a start-up cue.
- Trees: lawns twice as dense, woods denser, trees on both sides of streets, and a scatter
  over unmapped open ground. They are kept 7 m off the rails. Limits are 5k / 10k / 16k by
  quality. Trees are in 256 m patches with a low-detail version beyond about 260 m (draw calls
  about 200, triangles about 1.25M).
- Interiors: academic buildings, offices, residence halls and libraries now have up to six
  floors (from the floor count or the height). Stairs are at the back of the lobby, and E goes
  up or down. Academic buildings have tiered lecture halls: 0.3 m risers you walk up, red seats
  with writing ledges, a lectern with a professor, and a projected slide. Slides are generic
  intro topics chosen by building type. Each hall has up to 150 seated students in one merged
  mesh. Every third classroom is a computer lab. Rooms are numbered by floor (101, 201...).

## 2026-12-15 — Smoother terrain, no flickering roads

- The elevation tiles had small bumps. The worst cross-curvature under roads was 0.1/m, which
  can sag a 10 m road chord by about 1 m. So terrain.js blurs the grid (Gaussian, sigma 2 cells
  = 16 m) when it loads. The worst value is now 0.023/m, and the real hills are kept.
- Height lookups now use the same two triangles per cell as the rendered ground mesh (not
  bilinear), so ribbons, buildings, people and cars sit exactly on the visible ground.
- Layers sit further apart: path 6 cm, curb 9 cm, road 12 cm, markings 15 cm. Before, curb and
  road were 1 cm apart and flickered through each other in jagged patches. Cars ride 10 cm up
  so their wheels sit on the asphalt.
- Entrance steps reach 1.2 m down, so on a slope they never float or look half-buried.

## 2026-12-15 — Luxury cars with cabins, vehicle cameras, riding inside the Wolfline bus

- vehicles.js (new): two luxury body styles, a long sedan and an SUV. Each is built from side
  profiles: a hood section and a trunk section with wheel arches, thin door skins, a roof panel
  and a bottomless glass greenhouse. That leaves the cabin open to view: leather seats, wood
  trim, a dashboard with a screen, a console, a steering wheel, a headliner, and a seated
  driver in traffic cars. Trim adds black pillars, chrome, a slatted grille, LED lamps, a
  full-width tail bar, mirrors, handles, ten-spoke alloys and exhausts. Paint and trim use Phong
  for a gloss highlight; that is the one exception to "Lambert only".
- Traffic: 6 instanced meshes per body style (12 calls for all cars). Up to about +300k
  triangles with medium traffic. Low quality keeps 25 cars.
- Your car is a Wolfpack-red sedan. You sit in the driver's seat (the figure is re-parented to
  the car and posed seated). C cycles Chase / Driver's seat / Back seat / Hood. Inside views
  turn with the car, the mouse looks around, and the view eases back to the road. While inside,
  camera.near drops to 0.05 so the dashboard is not clipped.
- Wolfline bus: hollow low-floor body with door openings, window glass, 30+ seats, yellow grab
  poles, ceiling light strips, wheel humps, a driver, and seated students. "WOLFLINE" on the
  sign and sides. When you board you sit in a window seat. C cycles Outside / Your seat /
  Down the aisle / Front.
- Ceilings use up-facing normals so they take sky light, not the green ground bounce.

## 2026-12-15 — Real terrain, tunnel under the railway, sound

- Terrain: `fetch_terrain.py` samples AWS Terrain Tiles (terrarium, zoom 15, USGS 3DEP; zoom 16
  does not exist) onto an 8 m grid over the game area + 400 m, smoothed 3x3, stored in
  campus.json as Int16 decimetres relative to the Belltower ground (123.5 m). Relief here is
  about -43..+23 m. terrain.js draws it in 64-cell patches with a 1 px/m painted ground texture.
- Three heights: `natural()` = DEM; `raw()` = DEM + railway embankment (raised within 40 m of the
  rail at the tunnel, ramping back at 3 %); `ground()` = raw, but the tunnel floor inside the
  tunnel box. Roads drape on natural (so they do not climb the berm), rails on raw, everything
  else on ground. Buildings sit on their lowest corner with a plinth.
- Free Expression Tunnel: now a real cut through the embankment with the tracks on top. The
  terrain shader discards fragments inside the tunnel box (exact cut, no 8 m holes).
- Sound (audio.js): all synthesised with Web Audio, no files. Wind, birds by day, crickets at
  night, crowd murmur and traffic hum by nearby counts, engine for car/bus, footsteps
  (hard on paths, soft on grass), crash thud, horn (Q), doors, an hourly bell from the Belltower
  (quieter with distance; a game cue, not a claim about the real chime schedule). Starts on the
  Play click (browser rule). N mutes; menu "Sound: on/low/off" is saved.
- Cost: ~180 draw calls / ~1.0M triangles at the Belltower on medium.

## 2026-12-15 — Realism pass: real data, historic campus, signature landmarks

Exact per-building appearance needs photogrammetry (the dropped Google tiles). Overture's
open data for this area is thin: heights 1,208/2,134, floors 112, facade material 15, roof
shape 8, building parts 16. So realism comes from three layers:
- Real attributes where present: floor count -> window rows (when it fits the height), facade
  material -> family, roof shape -> gabled/hipped roof, `hd` marks real heights.
- Style rule: brick buildings <= 20 m within 330 m of the Court of North Carolina use the
  historic family (white 6-over-6 sash windows with keystones, arched ground-floor windows,
  slate hipped roof built by insetting the footprint). A rule, not per-building data.
- Known facts (buildings.js applyKnownFacts), from NC State sources: Belltower ~115 ft of Mount
  Airy granite, Romanesque/Gothic (rebuilt in details.js with buttresses, pointed belfry
  openings, crenellations and pinnacles; lit red at night); D. H. Hill eleven-story bookstack
  tower (1972) -> 11 floors, slit-window brick; 1911 Building Victorian with a broad Doric
  verandah of cream brick columns; Holladay Hall (1889) red brick. Sources: Wikipedia
  "North Carolina State University Memorial Belltower", facilities.ofa.ncsu.edu (1911 Building,
  Holladay Hall, D. H. Hill), Wikipedia "Free Expression Tunnel".
- Free Expression Tunnel: walk-through tunnel under the railroad with procedural student paint.
- Brick footways and herringbone plazas (Brickyard); 2.8k black lamp posts with lantern heads,
  lit at night. Atlas grew to 5x5 tiles (historic sash, arched sash, slate, slit brick).

## 2026-12-14 — Polish pass ("less wonky, less blocky")

- figure.js: rounded people (capsule body and limbs, sphere head, hair cap, shoes, backpack),
  smooth shading, shared by the player, the instanced students and indoor people; the stride
  eases in and out instead of snapping.
- Cars are extruded side profiles (hood, windshield, roofline, trunk) with bevelled edges,
  tinted glass and hubcaps; buses get rounded corners and a wrap-around window band.
- Trees: welded icosahedron lobes (smooth normals, same triangle count) and layered pines;
  capped at 3k/6k/9k by quality and split into 512 m patches so off-screen ones are culled.
- Buildings: projecting cornice (front, top, soffit) and a stone base; curbs along streets.
- Rendering: NeutralToneMapping; shadow map 2048 over +/-85 m (medium) snapped to texels in
  light space so shadows do not shimmer; camera near 0.5 / far = fog + 300 against depth flicker;
  FOV 60 (52 indoors, pitch -0.55) so walls lean less; camera wall-avoidance eases in fast and
  out slowly, look-at point smoothed, rotation direct.

## 2026-12-14 — Realistic facades and enterable buildings

- textures.js draws a 4x4 atlas (1024 px) of facade, roof and door tiles plus a glow twin for
  night windows. A patched Lambert material samples the tile named by a per-vertex `tile`
  attribute with fract() + textureGrad (no mip seams), so every building in a 256 m chunk is
  still one draw call. Anisotropy 4: the textured walls cost more per pixel.
- buildings.js: ground floor (4.2 m) + repeating 3.6 m floors + light cornice; windows are
  centred on each wall (whole tiles per edge). Families: brick, precast panel, glass, house
  siding (gable roof on simple small footprints), shopfront + stucco, parking deck. Entrance with
  canopy and step on the wall facing the nearest path (1,737 buildings); AC units on big roofs.
- interior.js builds one interior on entry (E at a door), sized from the footprint and
  furnished by kind (classrooms, library stacks, dining hall, residence lounge and bedrooms,
  apartment, gym court, shop, offices, parking). No ceiling; camera looks in from above.
  Walls feed the same 2D collision/occlusion the outdoor game uses. Students whose schedule
  puts them in that building sit at desks/tables; staff stand at the front. Exit on the red mat.
- Overture names with several values ("A;B") keep the first.

## 2026-12-14 — Vehicles, buses and campus life

- network.js builds walk / drive / bus graphs from the road and path polylines. Map lines often
  meet mid-line or stop short, so lines are split at shared vertices and loose ends within 2 m are
  snapped onto the nearest line: the footpath network went from 25% to 97% connected. A* routing.
- people.js: 70/130/200 students (low/medium/high) living in real residence halls, with a day
  schedule (classes out at :50, meals at dining halls 11-13:30 and 17-19:30, library, Brickyard
  hangouts, gym, joggers, home at night). Drawn with 8 instanced meshes in total; talk with E.
- traffic.js: 25/45/70 instanced cars on public streets (service drives excluded), driving on the
  right, following each other and stopping for pedestrians and the player; 4 campus buses on main
  streets that stop every 280-540 m (board with E when stopped). Routes are generic, not real
  Wolfline routes. Your car: V to call, E to drive, arcade physics, building and vehicle collision.
- Fixed a long-standing black blob in the sky: the sky dome (r = 3500 m) was beyond the camera far
  plane; it is now 1000 m and follows the camera.

## 2026-12-14 — Switched to a browser game; Unreal removed

The Unreal 5 + Cesium + Google Photorealistic 3D Tiles build crashed the GPU repeatedly on the
target laptop (AMD Radeon integrated graphics, 2 GB VRAM, 14 GB RAM). The user chose a stylized
browser game instead. All Unreal code, config, content and editor scripts were deleted (they remain
in git history before this commit).

- Data: Overpass (overpass-api.de) resets connections from the cloud session and the kumi mirror
  was down, so map data comes from Overture Maps (OpenStreetMap-derived, public S3).
  fetch_overture.py reads only Parquet footers and the overlapping row groups over HTTPS range
  requests: the main-campus slice downloads in about 30 s.
- build_web.py turns it into web/public/data/campus.json (0.7 MB): 2,134 buildings (heights from
  data, else floors x 3.6 m, else a default by type), 3,133 roads/paths, 153 areas, 13 landmarks
  resolved by name from buildings, areas, places or paths, with spawn points about 28 m back.
- Game: Three.js 0.180 + Vite 7. Geometry merged per 256 m chunk; one tiling window texture with an
  emissive twin for night; instanced trees; 2D collision against building edges; camera occlusion
  test in 2D with wall heights. Sun from the NOAA algorithm for Raleigh time (verified against the
  earlier C++ port's reference values).
- Verified in headless Chromium (SwiftShader): loads in about 3 s, no console errors, walking,
  map, fast travel, plaques and night all work. Software rendering here is slow; a real GPU is not.
- Tools/cleanup_unreal.ps1 lists and (with -Delete) removes Unreal leftovers on the laptop.

## 2026-12-14 — Second GPU crash: ray tracing still active; DX11 safe mode

With the token fixed the tileset loaded, then the GPU crashed right after "Creating RTPSO", i.e.
ray tracing was still on in that editor session. Added [SystemSettings] r.RayTracing.Enable=0 and
check_setup.ps1 -Safe (launches with -dx11: no ray tracing, lighter GPU load). create_level.py
also turns off World Bounds Checks, as Cesium recommends.

## 2026-12-14 — Safer rendering defaults after a GPU crash

The GPU crashed when the Google tiles first streamed in the editor. Turned off hardware ray tracing,
Substrate and MegaLights in DefaultEngine.ini (software Lumen, VSM, Nanite and TSR stay on) and
create_level.py now starts the tileset at 20 simultaneous loads. Re-enable per feature once the PC
is known to cope; `tilequality <sse> <loads>` changes tile streaming at runtime.

## 2026-12-14 — Editor scripts import their helper themselves

On first launch create_level.py failed with "No module named 'wolf_editor'": the Python
AdditionalPaths setting was in DefaultEditor.ini, but UPythonScriptPluginSettings is an Engine
config class. Each Tools/editor script now puts its own folder on sys.path before importing
wolf_editor, so no config is needed.

## 2026-12-14 — First successful build

WolfpackCityEditor builds on Windows 11 with Unreal 5.8.4, Cesium for Unreal 2.32.0 (project plugin)
and VS 2026 (MSVC 14.52). Editor opens and runs create_level.py on first launch.

## 2026-12-14 — First compile errors

UE treats shadowed names as errors (C4456–C4459). Fixed `AWolfHUD::SetHUDHidden(bool bHidden)` (hid
`AActor::bHidden`) and renamed `SetDate` parameters that matched members. A scripted sweep of every
parameter/local against own and engine base-class members found no others; keep new code free of
names like Owner, Instigator, Tags, Controller, Player, Canvas, bHidden.

## 2026-12-14 — .NET Framework SDK

First real build (UE 5.8.4, VS 2026 MSVC 14.52) stopped in UBT: SwarmInterface needs the .NET
Framework SDK 4.6+. `check_setup.ps1 -Fix` now detects it (NETFXSDK registry keys, as UBT does) and
adds the "Game development with C++" workload plus the .NET Framework 4.8 SDK via the VS installer.

## 2026-12-14 — Engine version follows Cesium

Cesium for Unreal v2.32.0 ships for Unreal 5.6–5.8 (no 5.9), so the project uses the newest of those
(5.8, installed next to 5.9).
`check_setup.ps1` reads the engine version of a Cesium plugin unzipped into `Plugins/`, picks the
matching installed engine, and with -Fix sets UE_ROOT and the .uproject EngineAssociation to it.

## 2026-12-14 — Setup checker

- `Tools/setup/check_setup.ps1` verifies UE 5.7 (finds it and sets UE_ROOT with -Fix), Cesium for
  Unreal (and its engine version), VS 2022 MSVC + Windows SDK, Git LFS, Python/venv, the mannequin,
  that a Cesium project token exists (never reads it), the level and the built module. -Build
  compiles and prints the first errors; -Run opens the editor, running create_level.py first if
  L_NCState is missing. Parse- and logic-tested with PowerShell 7 on Linux; not yet run on Windows.

## 2026-12-14 — Walkable-prototype pass

- Reviewed the play path (game mode, character, controller, HUD calls, create_level.py) for
  mismatches; all cross-class calls match their declarations. Still not compiled.
- `AWolfCharacter` shows a capsule-sized `/Engine/BasicShapes/Cylinder` stand-in when neither
  BP_WolfCharacter nor the Third Person mannequin exists, so the player is never invisible.
- Docs: editor scripts run from the Output Log in **Cmd** mode (`py "<file>"`); setup checklist now
  includes creating the Cesium project default token; README has a "Walk around campus" path.

## 2026-12-14 — Phases 0–3 scaffolded (code only; not yet built on Windows)

Status: written in a Linux container with no Unreal Engine, so the C++ has **not been compiled yet**.
The first Windows session must build (CLAUDE.md rule 4) and fix whatever the compiler reports.
The Python pipeline was tested (pytest, 9 tests) against synthetic OSM/DEM fixtures; it has not
yet been run against live Overpass/USGS because those hosts were blocked in the container.

- **Input without assets.** `AWolfPlayerController` builds the Enhanced Input mapping context and
  actions in C++ from the spec table, so there are no IA_/IMC_ assets to click together. Look input
  is scaled in C++ (`bEnableLegacyInputScales=False`).
- **Cesium through reflection.** The game module does not link CesiumRuntime. Origin sync
  (`CesiumGeoreference.OriginLatitude/Longitude/Height`), SunSky clock (`SolarTime`, `UpdateSun`),
  tileset stats (`GetLoadProgress`) and `tilequality` use UPROPERTY/UFUNCTION names. If a Cesium
  update renames one, the log says which property could not be read; nothing fails to build.
- **Own geodesy instead of Cesium's.** `UWolfGeoLibrary` and `Tools/pipeline/geo.py` implement the
  exact WGS84 -> ECEF -> ENU transform Cesium uses for a cartographic origin, so C++, Python and the
  tiles agree without calling Cesium.
- **Ground snapping.** Google tiles (and their physics meshes) arrive after BeginPlay. Spawning and
  every teleport hover the player, trace down until the same walkable surface is seen twice 0.6 s
  apart, then land. Timeout -> fly mode. This plus the fall guard covers the "falls through tiles" risk.
- **Fallback POIs.** `data/processed/pois.json` is committed as a *fallback* (hand estimates,
  `source: "fallback"`) so `tp` works before the pipeline runs. `build_all.py` overwrites it with
  OSM-resolved positions. The landmark registry lives in `Tools/pipeline/landmarks.json`.
- **Hillsborough Street strip** is resolved as "Hillsborough Street between its intersections with
  Pullen Road and Oberlin Road", as the plan says. Note: Oberlin Road meets Hillsborough Street
  *east* of the Belltower, while most of the shop strip lies *west* of it. Check this when the hero
  zone polygon is drawn in Phase 4.
- **Heightmap.** Resampled onto the ENU grid (north up, landscape-friendly sizes such as 2017/4033),
  with the exact Landscape import Location/Scale written to `heightmap_hero.json`.
- **Time of day / weather / HUD / save** were built early (Phase 5/8 groundwork) because they are
  small and listed in the v1 scope; materials, Niagara rain and chime audio are optional soft
  references that do nothing until the assets exist.
