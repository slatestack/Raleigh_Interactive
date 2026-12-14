"""Geodesy helpers: WGS84 <-> ECEF <-> local ENU, plus small 2D geometry tools.

ENU convention (shared with C++ UWolfGeoLibrary and the editor importers):
    x = metres east, y = metres north, z = metres up, from the origin on the
    WGS84 ellipsoid. Unreal (Cesium georeference) maps this to
    X = east * 100, Y = -north * 100, Z = up * 100 (centimetres, left-handed).

ENU is a rigid rotation + translation of ECEF, so these conversions are exact
(no projection distortion) and match what Cesium does under the hood.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Iterable, Sequence

WGS84_A = 6378137.0
WGS84_F = 1.0 / 298.257223563
WGS84_B = WGS84_A * (1.0 - WGS84_F)
WGS84_E2 = WGS84_F * (2.0 - WGS84_F)
WGS84_EP2 = WGS84_E2 / (1.0 - WGS84_E2)


def geodetic_to_ecef(lat_deg: float, lon_deg: float, h: float) -> tuple[float, float, float]:
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    sin_lat, cos_lat = math.sin(lat), math.cos(lat)
    n = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat)
    x = (n + h) * cos_lat * math.cos(lon)
    y = (n + h) * cos_lat * math.sin(lon)
    z = (n * (1.0 - WGS84_E2) + h) * sin_lat
    return x, y, z


def ecef_to_geodetic(x: float, y: float, z: float) -> tuple[float, float, float]:
    """Bowring's method with two refinement iterations (sub-millimetre)."""
    lon = math.atan2(y, x)
    p = math.hypot(x, y)
    theta = math.atan2(z * WGS84_A, p * WGS84_B)
    lat = math.atan2(
        z + WGS84_EP2 * WGS84_B * math.sin(theta) ** 3,
        p - WGS84_E2 * WGS84_A * math.cos(theta) ** 3,
    )
    for _ in range(2):
        sin_lat = math.sin(lat)
        n = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat)
        h = p / math.cos(lat) - n
        lat = math.atan2(z, p * (1.0 - WGS84_E2 * n / (n + h)))
    sin_lat = math.sin(lat)
    n = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat)
    h = p / math.cos(lat) - n
    return math.degrees(lat), math.degrees(lon), h


@dataclass(frozen=True)
class LocalFrame:
    """A local East-North-Up frame anchored at a geodetic origin."""

    lat0: float
    lon0: float
    h0: float = 0.0

    def __post_init__(self) -> None:
        lat = math.radians(self.lat0)
        lon = math.radians(self.lon0)
        object.__setattr__(self, "_ecef0", geodetic_to_ecef(self.lat0, self.lon0, self.h0))
        sl, cl = math.sin(lat), math.cos(lat)
        so, co = math.sin(lon), math.cos(lon)
        # Rows: east, north, up unit vectors in ECEF.
        object.__setattr__(
            self,
            "_rot",
            (
                (-so, co, 0.0),
                (-sl * co, -sl * so, cl),
                (cl * co, cl * so, sl),
            ),
        )

    def to_enu(self, lat: float, lon: float, h: float = None) -> tuple[float, float, float]:
        if h is None:
            h = self.h0
        x, y, z = geodetic_to_ecef(lat, lon, h)
        x0, y0, z0 = self._ecef0  # type: ignore[attr-defined]
        dx, dy, dz = x - x0, y - y0, z - z0
        r = self._rot  # type: ignore[attr-defined]
        return (
            r[0][0] * dx + r[0][1] * dy + r[0][2] * dz,
            r[1][0] * dx + r[1][1] * dy + r[1][2] * dz,
            r[2][0] * dx + r[2][1] * dy + r[2][2] * dz,
        )

    def to_geodetic(self, e: float, n: float, u: float = 0.0) -> tuple[float, float, float]:
        r = self._rot  # type: ignore[attr-defined]
        dx = r[0][0] * e + r[1][0] * n + r[2][0] * u
        dy = r[0][1] * e + r[1][1] * n + r[2][1] * u
        dz = r[0][2] * e + r[1][2] * n + r[2][2] * u
        x0, y0, z0 = self._ecef0  # type: ignore[attr-defined]
        return ecef_to_geodetic(x0 + dx, y0 + dy, z0 + dz)

    def to_enu_2d(self, lat: float, lon: float) -> tuple[float, float]:
        e, n, _ = self.to_enu(lat, lon, self.h0)
        return e, n


def enu_to_unreal_cm(e: float, n: float, u: float) -> tuple[float, float, float]:
    """Local ENU metres -> Unreal world centimetres (Cesium georeference axes)."""
    return e * 100.0, -n * 100.0, u * 100.0


def heading_to_unreal_yaw(heading_deg: float) -> float:
    """Compass heading (0 = north, clockwise) -> Unreal yaw (0 = +X = east)."""
    yaw = heading_deg - 90.0
    return (yaw + 180.0) % 360.0 - 180.0


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


# ---------------------------------------------------------------------------
# 2D geometry in local metres
# ---------------------------------------------------------------------------
Point = Sequence[float]


def polygon_area(ring: Sequence[Point]) -> float:
    """Signed shoelace area (positive = counter-clockwise)."""
    a = 0.0
    for i in range(len(ring)):
        x1, y1 = ring[i][0], ring[i][1]
        x2, y2 = ring[(i + 1) % len(ring)][0], ring[(i + 1) % len(ring)][1]
        a += x1 * y2 - x2 * y1
    return a / 2.0


def polygon_centroid(ring: Sequence[Point]) -> tuple[float, float]:
    a = polygon_area(ring)
    if abs(a) < 1e-9:
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return sum(xs) / len(xs), sum(ys) / len(ys)
    cx = cy = 0.0
    for i in range(len(ring)):
        x1, y1 = ring[i][0], ring[i][1]
        x2, y2 = ring[(i + 1) % len(ring)][0], ring[(i + 1) % len(ring)][1]
        cross = x1 * y2 - x2 * y1
        cx += (x1 + x2) * cross
        cy += (y1 + y2) * cross
    return cx / (6 * a), cy / (6 * a)


def point_in_polygon(x: float, y: float, ring: Sequence[Point]) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-300) + xi:
            inside = not inside
        j = i
    return inside


def closest_point_on_segment(px: float, py: float, a: Point, b: Point) -> tuple[float, float, float]:
    ax, ay, bx, by = a[0], a[1], b[0], b[1]
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
    cx, cy = ax + t * dx, ay + t * dy
    return cx, cy, math.hypot(px - cx, py - cy)


def closest_point_on_polyline(px: float, py: float, line: Sequence[Point]) -> tuple[float, float, float]:
    best = (line[0][0], line[0][1], math.hypot(px - line[0][0], py - line[0][1]))
    for i in range(len(line) - 1):
        c = closest_point_on_segment(px, py, line[i], line[i + 1])
        if c[2] < best[2]:
            best = c
    return best


def bearing_deg(from_xy: Point, to_xy: Point) -> float:
    """Compass heading from one local point to another (0 = north, clockwise)."""
    dx = to_xy[0] - from_xy[0]
    dy = to_xy[1] - from_xy[1]
    return math.degrees(math.atan2(dx, dy)) % 360.0


def simplify(points: Sequence[Point], tolerance: float) -> list:
    """Ramer-Douglas-Peucker on 2D (extra coordinates are carried along)."""
    if len(points) < 3 or tolerance <= 0:
        return list(points)
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        s, e = stack.pop()
        best_d, best_i = -1.0, -1
        for i in range(s + 1, e):
            _, _, d = closest_point_on_segment(points[i][0], points[i][1], points[s], points[e])
            if d > best_d:
                best_d, best_i = d, i
        if best_d > tolerance:
            keep[best_i] = True
            stack.append((s, best_i))
            stack.append((best_i, e))
    return [p for p, k in zip(points, keep) if k]


def bbox_of(points: Iterable[Point]) -> tuple[float, float, float, float]:
    xs, ys = [], []
    for p in points:
        xs.append(p[0])
        ys.append(p[1])
    return min(xs), min(ys), max(xs), max(ys)
