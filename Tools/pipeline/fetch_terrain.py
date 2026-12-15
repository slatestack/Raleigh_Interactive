"""Download ground elevation for the game area and write a height grid in local metres.

Source: the "Terrain Tiles" open dataset on AWS (Mapzen/Tilezen terrarium PNGs, built from
USGS 3DEP/NED in the US), zoom 15 (about 4 m per pixel here). Heights are encoded per pixel
as R*256 + G + B/256 - 32768 metres.

    python fetch_terrain.py            # writes data/raw/terrain.json

The grid is in local metres around the Belltower (x east, y north), 8 m spacing, padded
400 m beyond the game area so the horizon has hills too. Heights are stored relative to the
ground at the origin, in decimetres.
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import math
import os
import sys

import numpy as np
import requests
from PIL import Image

import config
import geo

URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
OUT = os.path.join(config.RAW_DIR, "terrain.json")


def tile_xy(lat, lon, z):
    n = 2 ** z
    lat_r = np.radians(lat)
    x = (np.asarray(lon) + 180) / 360 * n
    y = (1 - np.log(np.tan(lat_r) + 1 / np.cos(lat_r)) / np.pi) / 2 * n
    return x, y


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--zoom", type=int, default=15)
    ap.add_argument("--step", type=float, default=8.0)
    ap.add_argument("--pad", type=float, default=400.0)
    a = ap.parse_args(argv)

    frame = geo.LocalFrame(config.ORIGIN_LAT, config.ORIGIN_LON, 0.0)
    s, w, n, e = config.GAME_BBOX
    corners = [frame.to_enu(lat, lon, 0)[:2] for lat in (s, n) for lon in (w, e)]
    x0 = min(c[0] for c in corners) - a.pad
    x1 = max(c[0] for c in corners) + a.pad
    y0 = min(c[1] for c in corners) - a.pad
    y1 = max(c[1] for c in corners) + a.pad
    nx = int(math.ceil((x1 - x0) / a.step)) + 1
    ny = int(math.ceil((y1 - y0) / a.step)) + 1

    # lat/lon of every grid point
    lats = np.empty((ny, nx)); lons = np.empty((ny, nx))
    for j in range(ny):
        for i in range(nx):
            lat, lon, _ = frame.to_geodetic(x0 + i * a.step, y0 + j * a.step, 0.0)
            lats[j, i], lons[j, i] = lat, lon

    z = a.zoom
    tx0, ty1 = tile_xy(lats.min(), lons.min(), z)
    tx1, ty0 = tile_xy(lats.max(), lons.max(), z)
    txs = range(int(tx0), int(tx1) + 1)
    tys = range(int(ty0), int(ty1) + 1)
    mosaic = np.zeros((len(tys) * 256, len(txs) * 256))
    sess = requests.Session()
    for jy, ty in enumerate(tys):
        for ix, tx in enumerate(txs):
            r = sess.get(URL.format(z=z, x=tx, y=ty), timeout=60)
            r.raise_for_status()
            px = np.asarray(Image.open(io.BytesIO(r.content)).convert("RGB")).astype(np.float64)
            mosaic[jy * 256:(jy + 1) * 256, ix * 256:(ix + 1) * 256] = px[..., 0] * 256 + px[..., 1] + px[..., 2] / 256 - 32768
    print(f"[terrain] {len(txs) * len(tys)} tiles, {mosaic.min():.1f}..{mosaic.max():.1f} m")

    # bilinear sample at each grid point
    fx, fy = tile_xy(lats, lons, z)
    u = (fx - txs[0]) * 256 - 0.5
    v = (fy - tys[0]) * 256 - 0.5
    i0 = np.clip(np.floor(u).astype(int), 0, mosaic.shape[1] - 2)
    j0 = np.clip(np.floor(v).astype(int), 0, mosaic.shape[0] - 2)
    du, dv = np.clip(u - i0, 0, 1), np.clip(v - j0, 0, 1)
    h = (mosaic[j0, i0] * (1 - du) * (1 - dv) + mosaic[j0, i0 + 1] * du * (1 - dv)
         + mosaic[j0 + 1, i0] * (1 - du) * dv + mosaic[j0 + 1, i0 + 1] * du * dv)
    # light 3x3 smoothing removes the stair-steps of the source raster
    p = np.pad(h, 1, mode="edge")
    h = sum(p[1 + dj:1 + dj + ny, 1 + di:1 + di + nx] for dj in (-1, 0, 1) for di in (-1, 0, 1)) / 9.0

    oi, oj = int(round(-x0 / a.step)), int(round(-y0 / a.step))
    ref = float(h[oj, oi])
    dm = np.clip(np.round((h - ref) * 10), -32768, 32767).astype("<i2")
    out = {
        "source": "AWS Terrain Tiles (terrarium, USGS 3DEP/NED), zoom %d" % z,
        "x0": round(x0, 2), "y0": round(y0, 2), "step": a.step, "nx": nx, "ny": ny,
        "ref_m": round(ref, 2), "decimetres_b64": base64.b64encode(dm.tobytes()).decode("ascii"),
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f)
    print(f"[terrain] grid {nx}x{ny} at {a.step} m, ground at the Belltower {ref:.1f} m, relief {h.min() - ref:.1f}..{h.max() - ref:.1f} m -> {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
