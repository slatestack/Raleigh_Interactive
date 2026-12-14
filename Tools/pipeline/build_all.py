"""One command that regenerates data/processed from scratch.

    python build_all.py                 # fetch OSM + lidar (cached in data/raw) and rebuild
    python build_all.py --refresh       # re-download OSM even if cached
    python build_all.py --skip-lidar    # OSM only (no heightmap, POI elevations null)
    python build_all.py --stage         # also copy runtime files into Content/ for packaging
"""
from __future__ import annotations

import argparse
import shutil
import sys

import build_geojson
import config
import fetch_lidar
import fetch_osm
import stage_for_packaging


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--refresh", action="store_true", help="re-download OSM")
    ap.add_argument("--skip-lidar", action="store_true")
    ap.add_argument("--dem", nargs="*", help="local DEM GeoTIFFs (passed to fetch_lidar.py)")
    ap.add_argument("--stage", action="store_true", help="copy runtime JSON into Content/WolfpackCity/Data")
    args = ap.parse_args(argv)

    # From scratch: processed output is fully regenerated.
    if config.DATA_PROCESSED.exists():
        shutil.rmtree(config.DATA_PROCESSED)
    config.DATA_PROCESSED.mkdir(parents=True)

    rc = fetch_osm.main(["--force"] if args.refresh else [])
    if rc:
        return rc
    if not args.skip_lidar:
        rc = fetch_lidar.main(["--dem", *args.dem] if args.dem else [])
        if rc:
            return rc
    rc = build_geojson.main([])
    if rc:
        return rc
    if args.stage:
        stage_for_packaging.main([])
    print("[build_all] done ->", config.DATA_PROCESSED)
    return 0


if __name__ == "__main__":
    sys.exit(main())
