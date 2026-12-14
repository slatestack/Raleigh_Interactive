"""Download bare-earth elevation for the hero zone and export a 16-bit heightmap.

Default source: USGS 3DEP seamless DEM image service (1 m lidar where it
exists, which covers Raleigh). Alternative: local GeoTIFFs you downloaded from
NC OneMap / NC Spatial Data Download (any CRS; needs `rasterio` + `pyproj`).

The heightmap is resampled onto the game's local ENU grid (x east, y north),
so it lines up with the Cesium georeference without any rotation. Heights are
converted NAVD88 -> WGS84 ellipsoid (config.GEOID_UNDULATION_M) because Cesium
and Google tiles use ellipsoidal heights.

Outputs (data/processed):
    origin.json             ground height at the Belltower = world origin height
    heightmap_hero.png      16-bit grayscale, north up, Unreal landscape ready
    heightmap_hero.json     extent, resolution and the exact Unreal import values

Usage:
    python fetch_lidar.py                       # USGS 3DEP, hero bbox
    python fetch_lidar.py --dem a.tif b.tif     # local DEM tiles instead
    python fetch_lidar.py --resolution 2        # coarser grid
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Optional

import config
import geo

# Unreal landscape-friendly per-axis vertex counts (sections x components + 1).
LANDSCAPE_SIZES = [127, 253, 505, 1009, 2017, 4033, 8129]
MAX_TILE_PX = 2000
METRES_PER_DEG_LAT = 111_000.0


# ---------------------------------------------------------------------------
# Heightmap sampling (used by build_geojson.py)
# ---------------------------------------------------------------------------
class HeightmapSampler:
    """Bilinear sampling of the exported heightmap in local ENU metres."""

    def __init__(self, meta: dict, heights):
        self.meta = meta
        self.h = heights  # numpy float32 [rows (north->south), cols (west->east)] in ENU up metres
        self.x0 = meta["x_min_m"]
        self.y_top = meta["y_max_m"]
        self.res = meta["resolution_m"]

    @classmethod
    def load(cls, meta_path: Path) -> "HeightmapSampler":
        import numpy as np
        from PIL import Image

        meta = json.loads(Path(meta_path).read_text())
        img = Image.open(Path(meta_path).with_name(meta["png"]))
        raw = np.array(img, dtype=np.float32)
        heights = meta["z_min_m"] + raw / 65535.0 * (meta["z_max_m"] - meta["z_min_m"])
        return cls(meta, heights)

    def sample_enu(self, x: float, y: float) -> Optional[float]:
        col = (x - self.x0) / self.res
        row = (self.y_top - y) / self.res
        rows, cols = self.h.shape
        if not (0 <= col <= cols - 1 and 0 <= row <= rows - 1):
            return None
        c0, r0 = int(math.floor(col)), int(math.floor(row))
        c1, r1 = min(c0 + 1, cols - 1), min(r0 + 1, rows - 1)
        tc, tr = col - c0, row - r0
        top = self.h[r0, c0] * (1 - tc) + self.h[r0, c1] * tc
        bot = self.h[r1, c0] * (1 - tc) + self.h[r1, c1] * tc
        return float(top * (1 - tr) + bot * tr)


# ---------------------------------------------------------------------------
# Grid planning
# ---------------------------------------------------------------------------
def pick_size(extent_m: float, res: float) -> int:
    need = int(math.ceil(extent_m / res)) + 1
    for s in LANDSCAPE_SIZES:
        if s >= need:
            return s
    return LANDSCAPE_SIZES[-1]


def plan_grid(frame: geo.LocalFrame, bbox, res: float) -> dict:
    s, w, n, e = bbox
    corners = [frame.to_enu_2d(lat, lon) for lat in (s, n) for lon in (w, e)]
    xs, ys = [c[0] for c in corners], [c[1] for c in corners]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    cols = pick_size(max(xs) - min(xs), res)
    rows = pick_size(max(ys) - min(ys), res)
    x_min = round(cx - (cols - 1) * res / 2, 2)
    y_max = round(cy + (rows - 1) * res / 2, 2)
    return {"cols": cols, "rows": rows, "x_min_m": x_min, "y_max_m": y_max,
            "x_max_m": round(x_min + (cols - 1) * res, 2), "y_min_m": round(y_max - (rows - 1) * res, 2),
            "resolution_m": res}


def grid_latlon(frame: geo.LocalFrame, grid: dict, step: int = 64):
    """Exact geodetic coordinates on a coarse lattice, bilinearly densified.

    Returns (lat, lon, u0) arrays of shape [rows, cols]; u0 is the ENU 'up' of
    the ellipsoid surface at h = h0 below each grid point (Earth curvature).
    """
    import numpy as np

    rows, cols, res = grid["rows"], grid["cols"], grid["resolution_m"]
    rr = list(range(0, rows, step)) + ([rows - 1] if (rows - 1) % step else [])
    cc = list(range(0, cols, step)) + ([cols - 1] if (cols - 1) % step else [])
    lat_c = np.zeros((len(rr), len(cc)))
    lon_c = np.zeros_like(lat_c)
    up_c = np.zeros_like(lat_c)
    for i, r in enumerate(rr):
        for j, c in enumerate(cc):
            x = grid["x_min_m"] + c * res
            y = grid["y_max_m"] - r * res
            lat, lon, _ = frame.to_geodetic(x, y, 0.0)
            lat_c[i, j], lon_c[i, j] = lat, lon
            up_c[i, j] = frame.to_enu(lat, lon, frame.h0)[2]

    def densify(a):
        tmp = np.empty((len(rr), cols))
        for i in range(len(rr)):
            tmp[i] = np.interp(np.arange(cols), cc, a[i])
        out = np.empty((rows, cols))
        for j in range(cols):
            out[:, j] = np.interp(np.arange(rows), rr, tmp[:, j])
        return out

    return densify(lat_c), densify(lon_c), densify(up_c)


# ---------------------------------------------------------------------------
# DEM sources
# ---------------------------------------------------------------------------
class GeoRaster:
    """A north-up raster in EPSG:4326 (pixel-is-area)."""

    def __init__(self, data, west: float, north: float, dlon: float, dlat: float, nodata=None):
        self.data, self.west, self.north, self.dlon, self.dlat, self.nodata = data, west, north, dlon, dlat, nodata

    def sample(self, lat, lon):
        import numpy as np

        col = (lon - self.west) / self.dlon - 0.5
        row = (self.north - lat) / self.dlat - 0.5
        rows, cols = self.data.shape
        col = np.clip(col, 0, cols - 1.000001)
        row = np.clip(row, 0, rows - 1.000001)
        c0, r0 = np.floor(col).astype(int), np.floor(row).astype(int)
        tc, tr = col - c0, row - r0
        d = self.data
        top = d[r0, c0] * (1 - tc) + d[r0, c0 + 1] * tc
        bot = d[r0 + 1, c0] * (1 - tc) + d[r0 + 1, c0 + 1] * tc
        return top * (1 - tr) + bot * tr


def read_tiff_bytes(blob: bytes):
    import io

    import numpy as np

    try:
        import tifffile

        return np.asarray(tifffile.imread(io.BytesIO(blob)), dtype=np.float32)
    except ImportError:
        from PIL import Image

        return np.asarray(Image.open(io.BytesIO(blob)), dtype=np.float32)


def fetch_usgs(bbox_deg, res_m: float) -> GeoRaster:
    """Mosaic USGS 3DEP exportImage tiles covering bbox_deg at ~res_m."""
    import numpy as np
    import requests

    s, w, n, e = bbox_deg
    dlat = res_m / METRES_PER_DEG_LAT
    dlon = res_m / (METRES_PER_DEG_LAT * math.cos(math.radians((s + n) / 2)))
    total_cols = int(math.ceil((e - w) / dlon))
    total_rows = int(math.ceil((n - s) / dlat))
    e, s = w + total_cols * dlon, n - total_rows * dlat
    out = np.full((total_rows, total_cols), np.nan, dtype=np.float32)
    for r0 in range(0, total_rows, MAX_TILE_PX):
        for c0 in range(0, total_cols, MAX_TILE_PX):
            rows = min(MAX_TILE_PX, total_rows - r0)
            cols = min(MAX_TILE_PX, total_cols - c0)
            tw, tn = w + c0 * dlon, n - r0 * dlat
            te, ts = tw + cols * dlon, tn - rows * dlat
            params = {
                "bbox": f"{tw},{ts},{te},{tn}", "bboxSR": 4326, "imageSR": 4326,
                "size": f"{cols},{rows}", "format": "tiff", "pixelType": "F32",
                "noData": -9999, "noDataInterpretation": "esriNoDataMatchAny",
                "interpolation": "RSP_BilinearInterpolation", "compression": "None", "f": "image",
            }
            print(f"[fetch_lidar] USGS tile rows {r0}-{r0 + rows} cols {c0}-{c0 + cols}", flush=True)
            resp = requests.get(config.USGS_3DEP_EXPORT, params=params, timeout=300,
                                headers={"User-Agent": config.USER_AGENT})
            resp.raise_for_status()
            if not resp.content.startswith((b"II*\x00", b"MM\x00*")):
                raise SystemExit(f"[fetch_lidar] unexpected response: {resp.content[:300]!r}")
            tile = read_tiff_bytes(resp.content)
            out[r0:r0 + rows, c0:c0 + cols] = tile[:rows, :cols]
    out[out <= -9000] = np.nan
    return GeoRaster(out, w, n, dlon, dlat)


def load_local_dems(paths: list, bbox_deg, res_m: float) -> GeoRaster:
    """Reproject local DEM GeoTIFFs (any CRS) onto a lat/lon raster."""
    import numpy as np

    try:
        import rasterio
        from pyproj import Transformer
    except ImportError:
        raise SystemExit("[fetch_lidar] local DEMs need: pip install rasterio pyproj")
    s, w, n, e = bbox_deg
    dlat = res_m / METRES_PER_DEG_LAT
    dlon = res_m / (METRES_PER_DEG_LAT * math.cos(math.radians((s + n) / 2)))
    cols, rows = int(math.ceil((e - w) / dlon)), int(math.ceil((n - s) / dlat))
    lon = w + (np.arange(cols) + 0.5) * dlon
    lat = n - (np.arange(rows) + 0.5) * dlat
    LON, LAT = np.meshgrid(lon, lat)
    out = np.full((rows, cols), np.nan, dtype=np.float32)
    for p in paths:
        with rasterio.open(p) as ds:
            tr = Transformer.from_crs("EPSG:4326", ds.crs, always_xy=True)
            X, Y = tr.transform(LON, LAT)
            band = ds.read(1).astype(np.float32)
            if ds.nodata is not None:
                band[band == ds.nodata] = np.nan
            inv = ~ds.transform
            C, R = inv * (X, Y)
            C, R = C - 0.5, R - 0.5
            ok = (C >= 0) & (R >= 0) & (C < ds.width - 1) & (R < ds.height - 1) & np.isnan(out)
            c0, r0 = np.floor(C[ok]).astype(int), np.floor(R[ok]).astype(int)
            tc, trr = C[ok] - c0, R[ok] - r0
            v = (band[r0, c0] * (1 - tc) + band[r0, c0 + 1] * tc) * (1 - trr) + \
                (band[r0 + 1, c0] * (1 - tc) + band[r0 + 1, c0 + 1] * tc) * trr
            # NC lidar DEMs are often in US survey feet.
            unit = (ds.crs.linear_units or "").lower()
            if "foot" in unit or "feet" in unit:
                v = v * 0.3048006096
            out[ok] = v
    return GeoRaster(out, w, n, dlon, dlat)


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------
def fill_nans(a):
    import numpy as np

    if not np.isnan(a).any():
        return a
    good = ~np.isnan(a)
    if not good.any():
        raise SystemExit("[fetch_lidar] DEM has no valid samples in the hero zone")
    # Nearest-row/column fill is enough for small gaps at the raster edge.
    idx = np.where(good, np.arange(a.shape[1]), 0)
    np.maximum.accumulate(idx, axis=1, out=idx)
    a = a[np.arange(a.shape[0])[:, None], idx]
    a = np.where(np.isnan(a), np.nanmean(a), a)
    return a


def unreal_import_values(grid: dict, z_min: float, z_max: float) -> dict:
    span = max(z_max - z_min, 0.01)
    z_scale = span * 12800.0 / 65535.0
    mid_z_m = z_min + span * 32768.0 / 65535.0
    return {
        "location_cm": [grid["x_min_m"] * 100.0, -grid["y_max_m"] * 100.0, round(mid_z_m * 100.0, 2)],
        "scale": [grid["resolution_m"] * 100.0, grid["resolution_m"] * 100.0, round(z_scale, 5)],
        "note": "Landscape mode > Import from File: use these Location and Scale; heightmap row 0 is north.",
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("S", "W", "N", "E"), default=config.HERO_BBOX)
    ap.add_argument("--resolution", type=float, default=config.HEIGHTMAP_RESOLUTION_M)
    ap.add_argument("--dem", nargs="*", help="local DEM GeoTIFFs instead of USGS")
    ap.add_argument("--geoid", type=float, default=config.GEOID_UNDULATION_M)
    ap.add_argument("--out", default=str(config.DATA_PROCESSED))
    args = ap.parse_args(argv)

    import numpy as np
    from PIL import Image

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    # 1) Plan the grid around a provisional origin (height does not affect x/y).
    frame0 = geo.LocalFrame(config.ORIGIN_LAT, config.ORIGIN_LON, config.ORIGIN_HEIGHT_DEFAULT)
    grid = plan_grid(frame0, tuple(args.bbox), args.resolution)
    corners = [frame0.to_geodetic(x, y, 0.0) for x in (grid["x_min_m"], grid["x_max_m"])
               for y in (grid["y_min_m"], grid["y_max_m"])]
    margin = 30.0 / METRES_PER_DEG_LAT
    fetch_bbox = (min(c[0] for c in corners) - margin, min(c[1] for c in corners) - margin,
                  max(c[0] for c in corners) + margin, max(c[1] for c in corners) + margin)
    print(f"[fetch_lidar] grid {grid['cols']}x{grid['rows']} @ {args.resolution} m; DEM bbox {fetch_bbox}")

    # 2) Get the DEM (orthometric NAVD88 metres).
    dem = load_local_dems(args.dem, fetch_bbox, args.resolution) if args.dem else fetch_usgs(fetch_bbox, args.resolution)

    # 3) Origin = bare-earth ground at the Belltower, as an ellipsoidal height.
    H0 = float(dem.sample(np.array([config.ORIGIN_LAT]), np.array([config.ORIGIN_LON]))[0])
    if math.isnan(H0):
        raise SystemExit("[fetch_lidar] DEM has no value at the origin")
    h0 = round(H0 + args.geoid, 3)
    frame = geo.LocalFrame(config.ORIGIN_LAT, config.ORIGIN_LON, h0)
    origin = {"lat": config.ORIGIN_LAT, "lon": config.ORIGIN_LON, "height_ellipsoid_m": h0,
              "height_navd88_m": round(H0, 3), "geoid_undulation_m": args.geoid,
              "source": "USGS 3DEP" if not args.dem else "local DEM"}
    (out / "origin.json").write_text(json.dumps(origin, indent=1))
    print(f"[fetch_lidar] origin ground: NAVD88 {H0:.2f} m -> ellipsoid {h0:.2f} m")

    # 4) Resample onto the ENU grid and convert to ENU 'up'.
    lat, lon, u0 = grid_latlon(frame, grid)
    H = fill_nans(dem.sample(lat, lon).astype(np.float64))
    z = u0 + (H + args.geoid - h0)
    z_min, z_max = float(np.floor(z.min())), float(np.ceil(z.max()))
    img = np.round((z - z_min) / max(z_max - z_min, 0.01) * 65535.0).astype(np.uint16)
    png = "heightmap_hero.png"
    Image.fromarray(img).save(out / png)  # uint16 array -> 16-bit grayscale PNG
    meta = dict(grid)
    meta.update({
        "png": png, "z_min_m": z_min, "z_max_m": z_max, "frame": "local_enu",
        "origin": {"lat": frame.lat0, "lon": frame.lon0, "height_ellipsoid_m": h0},
        "bbox_deg": list(args.bbox), "unreal": unreal_import_values(grid, z_min, z_max),
        "source": origin["source"], "attribution": "Elevation: U.S. Geological Survey 3D Elevation Program",
    })
    (out / "heightmap_hero.json").write_text(json.dumps(meta, indent=1))
    print(f"[fetch_lidar] wrote {png} ({grid['cols']}x{grid['rows']}), z {z_min}..{z_max} m")
    return 0


if __name__ == "__main__":
    sys.exit(main())
