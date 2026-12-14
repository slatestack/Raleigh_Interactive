"""Download OpenStreetMap data for NC State (main campus + Centennial) via Overpass.

Usage:
    python fetch_osm.py                 # writes data/raw/osm_ncstate.json
    python fetch_osm.py --bbox S W N E  # custom box
    python fetch_osm.py --force         # re-download even if the file exists

Output is raw Overpass JSON with `out geom`, so ways carry their own
coordinates and build_geojson.py never needs a node lookup.
"""
from __future__ import annotations

import argparse
import json
import sys
import time

import config

QUERY_TEMPLATE = """
[out:json][timeout:240][maxsize:1073741824];
(
  way["highway"]({bbox});
  way["railway"]({bbox});
  way["building"]({bbox});
  relation["building"]({bbox});
  way["building:part"]({bbox});
  way["amenity"]({bbox});
  way["leisure"]({bbox});
  way["landuse"]({bbox});
  way["natural"]({bbox});
  relation["natural"="water"]({bbox});
  way["water"]({bbox});
  way["tunnel"]({bbox});
  way["man_made"]({bbox});
  way["tourism"]({bbox});
  way["place"]({bbox});
  node["natural"="tree"]({bbox});
  node["amenity"~"^(bench|bicycle_parking|waste_basket|drinking_water|fountain|clock)$"]({bbox});
  node["highway"~"^(street_lamp|bus_stop|crossing|traffic_signals)$"]({bbox});
  node["public_transport"="platform"]({bbox});
  node["name"]({bbox});
  node["man_made"]({bbox});
  node["tourism"]({bbox});
  node["historic"]({bbox});
  way["historic"]({bbox});
  relation["route"="bus"]({bbox});
);
out body geom qt;
"""


def build_query(bbox: tuple[float, float, float, float]) -> str:
    s, w, n, e = bbox
    return QUERY_TEMPLATE.replace("{bbox}", f"{s},{w},{n},{e}")


def fetch(bbox, endpoints=None, retries: int = 3) -> dict:
    import requests  # imported lazily so tests do not need it

    query = build_query(bbox)
    endpoints = endpoints or config.OVERPASS_ENDPOINTS
    last_err: Exception | None = None
    for attempt in range(retries):
        for url in endpoints:
            try:
                print(f"[fetch_osm] POST {url} (attempt {attempt + 1})", flush=True)
                r = requests.post(
                    url,
                    data={"data": query},
                    headers={"User-Agent": config.USER_AGENT},
                    timeout=300,
                )
                if r.status_code == 429 or r.status_code >= 500:
                    raise RuntimeError(f"HTTP {r.status_code}: {r.text[:200]}")
                r.raise_for_status()
                data = r.json()
                if "elements" not in data:
                    raise RuntimeError("Overpass response has no 'elements'")
                return data
            except Exception as exc:  # noqa: BLE001 - report and try the next mirror
                last_err = exc
                print(f"[fetch_osm]   failed: {exc}", file=sys.stderr)
        time.sleep(10 * (attempt + 1))
    raise SystemExit(f"[fetch_osm] all Overpass endpoints failed: {last_err}")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("S", "W", "N", "E"), default=config.CAMPUS_BBOX)
    ap.add_argument("--out", default=str(config.RAW_OSM))
    ap.add_argument("--endpoint", action="append", help="Overpass endpoint (repeatable)")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--print-query", action="store_true")
    args = ap.parse_args(argv)

    if args.print_query:
        print(build_query(tuple(args.bbox)))
        return 0

    from pathlib import Path

    out = Path(args.out)
    if out.exists() and not args.force:
        print(f"[fetch_osm] {out} exists; use --force to re-download")
        return 0
    out.parent.mkdir(parents=True, exist_ok=True)
    data = fetch(tuple(args.bbox), args.endpoint)
    data["wolf_meta"] = {"bbox": list(args.bbox), "fetched_unix": int(time.time())}
    out.write_text(json.dumps(data))
    print(f"[fetch_osm] wrote {len(data['elements'])} elements to {out} ({out.stat().st_size / 1e6:.1f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
