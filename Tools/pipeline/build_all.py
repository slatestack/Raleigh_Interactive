"""Regenerate the game's map file in one go.

    python build_all.py            # download the campus slice (cached) and rebuild campus.json
    python build_all.py --refresh  # download again even if data/raw/overture exists
"""
from __future__ import annotations

import argparse
import sys

import build_web
import fetch_overture
import fetch_terrain


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args(argv)
    rc = fetch_overture.main(["--force"] if a.refresh else [])
    rc = rc or fetch_terrain.main([])
    return rc or build_web.main([])


if __name__ == "__main__":
    sys.exit(main())
