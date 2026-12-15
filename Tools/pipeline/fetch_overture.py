"""Download the campus slice of Overture Maps (open data, mostly OpenStreetMap) from S3.

Overture publishes GeoParquet on a public S3 bucket. Each file's footer lists the
bounding box of every row group, so we read only the footers, then fetch just the
row groups that overlap the campus box, with plain HTTPS range requests (no AWS
SDK, works through an HTTPS proxy).

    python fetch_overture.py                       # default campus box, latest known release
    python fetch_overture.py --bbox S W N E --release 2026-11-18.0

Writes data/raw/overture/<type>.geojson (WGS84). Data: Overture Maps Foundation,
ODbL (OpenStreetMap) and other open licences; see docs/assets.md.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import io
import json
import os
import re
import sys
import threading
import time

import pyarrow.parquet as pq
import requests
import shapely
from shapely import wkb

import config

BUCKET = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com"
DEFAULT_RELEASE = "2026-11-18.0"
TYPES = {
    "building": ("buildings", ["id", "geometry", "names", "height", "num_floors", "min_height", "min_floor", "class", "subtype",
                               "has_parts", "facade_color", "facade_material", "roof_material", "roof_shape", "roof_height",
                               "roof_direction", "roof_orientation", "roof_color"]),
    "building_part": ("buildings", ["id", "geometry", "names", "building_id", "height", "num_floors", "min_height", "min_floor",
                                    "facade_color", "facade_material", "roof_material", "roof_shape", "roof_height",
                                    "roof_direction", "roof_orientation", "roof_color"]),
    "segment": ("transportation", ["id", "geometry", "names", "subtype", "class", "subclass"]),
    "land_use": ("base", ["id", "geometry", "names", "subtype", "class"]),
    "land_cover": ("base", ["id", "geometry", "subtype"]),
    "water": ("base", ["id", "geometry", "names", "subtype", "class"]),
    "place": ("places", ["id", "geometry", "names", "categories", "confidence"]),
}
OUT_DIR = os.path.join(config.RAW_DIR, "overture")
_session = threading.local()


def http() -> requests.Session:
    if not hasattr(_session, "s"):
        _session.s = requests.Session()
    return _session.s


def list_files(release: str, theme: str, typ: str) -> list[tuple[str, int]]:
    out, token = [], None
    while True:
        params = {"list-type": "2", "prefix": f"release/{release}/theme={theme}/type={typ}/"}
        if token:
            params["continuation-token"] = token
        r = http().get(BUCKET + "/", params=params, timeout=60)
        r.raise_for_status()
        out += [(k, int(s)) for k, s in re.findall(r"<Key>([^<]+\.parquet)</Key>.*?<Size>(\d+)</Size>", r.text)]
        m = re.search(r"<NextContinuationToken>([^<]+)</NextContinuationToken>", r.text)
        if not m:
            return out
        token = m.group(1)


class RangeFile(io.RawIOBase):
    """Seekable read-only file over HTTP range requests, with a small block cache."""

    BLOCK = 1 << 20

    def __init__(self, url: str, size: int):
        self.url, self.size, self.pos, self.cache = url, size, 0, {}

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset if whence == 0 else self.pos + offset if whence == 1 else self.size + offset
        return self.pos

    def _get(self, start: int, end: int) -> bytes:
        for attempt in range(4):
            try:
                r = http().get(self.url, headers={"Range": f"bytes={start}-{end - 1}"}, timeout=120)
                r.raise_for_status()
                return r.content
            except requests.RequestException:
                if attempt == 3:
                    raise
                time.sleep(1.5 * (attempt + 1))
        return b""

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.size - self.pos
        n = max(0, min(n, self.size - self.pos))
        if n == 0:
            return b""
        start, end = self.pos, self.pos + n
        if n > self.BLOCK:  # large column chunk: fetch directly
            data = self._get(start, end)
        else:
            parts = []
            for b in range(start // self.BLOCK, (end - 1) // self.BLOCK + 1):
                if b not in self.cache:
                    self.cache[b] = self._get(b * self.BLOCK, min((b + 1) * self.BLOCK, self.size))
                parts.append(self.cache[b])
            buf = b"".join(parts)
            off = start - (start // self.BLOCK) * self.BLOCK
            data = buf[off:off + n]
        self.pos = end
        return data

    def readinto(self, b):
        data = self.read(len(b))
        b[:len(data)] = data
        return len(data)


def overlapping_row_groups(pf: pq.ParquetFile, bbox) -> list[int]:
    s, w, n, e = bbox
    md = pf.metadata
    names = [md.schema.column(i).path for i in range(md.num_columns)]
    try:
        ix = {k: names.index(f"bbox.{k}") for k in ("xmin", "xmax", "ymin", "ymax")}
    except ValueError:
        return list(range(md.num_row_groups))
    hits = []
    for g in range(md.num_row_groups):
        rg = md.row_group(g)
        st = {k: rg.column(i).statistics for k, i in ix.items()}
        if any(v is None or not v.has_min_max for v in st.values()):
            hits.append(g)
            continue
        if st["xmin"].min <= e and st["xmax"].max >= w and st["ymin"].min <= n and st["ymax"].max >= s:
            hits.append(g)
    return hits


def to_jsonable(v):
    if isinstance(v, dict):
        return {k: to_jsonable(x) for k, x in v.items() if x is not None}
    if isinstance(v, list):
        return [to_jsonable(x) for x in v]
    return v


def fetch_type(release: str, typ: str, bbox, workers: int = 24) -> list[dict]:
    theme, columns = TYPES[typ]
    files = list_files(release, theme, typ)
    print(f"[overture] {typ}: {len(files)} files; scanning footers...", flush=True)
    box = shapely.box(bbox[1], bbox[0], bbox[3], bbox[2])

    def scan(item):
        key, size = item
        pf = pq.ParquetFile(RangeFile(f"{BUCKET}/{key}", size))
        return key, size, overlapping_row_groups(pf, bbox), pf

    feats = []
    with cf.ThreadPoolExecutor(workers) as ex:
        hits = [h for h in ex.map(scan, files) if h[2]]
    print(f"[overture] {typ}: {sum(len(h[2]) for h in hits)} row groups in {len(hits)} files overlap", flush=True)

    def read(h):
        key, size, groups, _ = h
        pf = pq.ParquetFile(RangeFile(f"{BUCKET}/{key}", size))
        have = set(pf.schema_arrow.names)
        cols = [c for c in columns if c in have] + ["bbox"]
        out = []
        for g in groups:
            t = pf.read_row_group(g, columns=cols).to_pylist()
            for row in t:
                bb = row.get("bbox") or {}
                if bb and (bb["xmin"] > bbox[3] or bb["xmax"] < bbox[1] or bb["ymin"] > bbox[2] or bb["ymax"] < bbox[0]):
                    continue
                geom = wkb.loads(row.pop("geometry"))
                if not geom.intersects(box):
                    continue
                row.pop("bbox", None)
                out.append({"type": "Feature", "geometry": shapely.geometry.mapping(geom), "properties": to_jsonable(row)})
        return out

    with cf.ThreadPoolExecutor(min(workers, max(1, len(hits)))) as ex:
        for part in ex.map(read, hits):
            feats += part
    print(f"[overture] {typ}: {len(feats)} features", flush=True)
    return feats


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("S", "W", "N", "E"), default=list(config.GAME_BBOX))
    ap.add_argument("--release", default=DEFAULT_RELEASE)
    ap.add_argument("--types", nargs="*", default=list(TYPES))
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args(argv)
    os.makedirs(OUT_DIR, exist_ok=True)
    for typ in a.types:
        path = os.path.join(OUT_DIR, f"{typ}.geojson")
        if os.path.exists(path) and not a.force:
            print(f"[overture] {typ}: {path} exists (use --force)")
            continue
        feats = fetch_type(a.release, typ, a.bbox)
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"type": "FeatureCollection", "release": a.release, "bbox": a.bbox, "features": feats}, f)
    return 0


if __name__ == "__main__":
    sys.exit(main())
