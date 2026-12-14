# Wolfpack City — rules for Claude Code

## What this is
A stylized third-person exploration game of the real NC State campus that runs in the browser
(Three.js + Vite). It must stay light enough for a laptop with integrated graphics (2 GB VRAM).
The earlier Unreal Engine + Google 3D Tiles version was dropped for that reason (docs/decisions.md).

## Layout
- web/ — the game. `npm run dev` to play, `npm run build` for web/dist.
- Tools/pipeline/ — Python: fetch_overture.py (campus slice from Overture Maps on S3) and
  build_web.py (writes web/public/data/campus.json). Tests: `.venv/bin/python -m pytest tests`.
- Tools/pipeline/landmarks.json — landmark registry and plaque text.

## Conventions
- Map coordinates are metres from the Memorial Belltower origin (config.py): x = east, y = north.
  three.js world: x = east, y = up, z = -north. Headings are degrees clockwise from north.
- Keep draw calls low: merge geometry per 256 m chunk, instance repeated props (trees), Lambert materials.
- Every new feature gets a key or setting and a line in the in-game help (#help in web/index.html).
- Plaque text is short and factual; do not invent facts about real places.

## Definition of done
- `npm run build` succeeds; pipeline tests pass; the game loads and plays in a browser with no
  console errors (check with Playwright and a screenshot).
- A short note in docs/decisions.md.
- Tell the user exactly what to click and what they should see.
