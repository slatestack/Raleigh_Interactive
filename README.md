# Wolfpack City

A stylized, low-poly 3D walk around the real NC State campus in Raleigh, in the browser.
The campus (2,100+ buildings with real footprints and heights, streets, footpaths, parks,
water and landmarks) is generated from open map data, so it runs on an ordinary laptop.

## Play

- **Online:** open the published link (no install).
- **Locally:** needs [Node.js](https://nodejs.org) 20+.
  ```powershell
  cd web
  npm install
  npm run dev        # then open the address it prints, e.g. http://localhost:5173
  ```
  `npm run build` makes a static copy in `web/dist/` that any web host can serve.

Controls: **WASD** move, **mouse** look (click the game first), **Shift** sprint, **Space** jump,
**V** call your car, **E** go into a building at its door / drive / board a bus / read a plaque / talk,
**R** read a plaque when a door is also near,
**M** map and fast travel, **F** fly, **T** skip an hour, **Q** horn, **C** change camera in a car or bus, **N** sound on/off, **K** music on/off, **H** all controls.

## Layout

| Path | What |
|---|---|
| `web/` | The game (Three.js + Vite). `src/world.js` builds the campus, `player.js` the character and camera, `hud.js` the compass/minimap/map, `sky.js` day and night, `buildings.js` + `textures.js` facades, `interior.js` building interiors, `people.js` students and their schedules, `traffic.js` traffic and your car, `vehicles.js` car and bus models, `trains.js` trains and level crossings, `network.js` road/path routing, `terrain.js` hills, `audio.js` sound. |
| `web/public/data/campus.json` | The campus map the game loads (generated, committed). |
| `Tools/pipeline/` | Python that downloads the campus from Overture Maps and the ground heights from AWS Terrain Tiles, and writes `campus.json`. |
| `Tools/pipeline/landmarks.json` | Landmarks, their plaque text and how they are found in the data. |
| `Tools/cleanup_unreal.ps1` | Frees disk space left over from the earlier Unreal Engine version. |
| `docs/decisions.md` | What was decided and why. |

## Rebuild the map data (optional)

```powershell
cd Tools/pipeline
py -3 -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python build_all.py        # downloads ~10 MB into data/raw, writes web/public/data/campus.json
.venv\Scripts\python -m pytest tests
```

Map data © OpenStreetMap contributors (ODbL) via the Overture Maps Foundation.
Personal project; not affiliated with or endorsed by NC State University.
