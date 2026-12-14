import math

import geo


def test_ecef_roundtrip():
    for lat, lon, h in [(35.7863, -78.6638, 75.0), (0, 0, 0), (-45.5, 170.2, 1200.0)]:
        back = geo.ecef_to_geodetic(*geo.geodetic_to_ecef(lat, lon, h))
        assert abs(back[0] - lat) < 1e-9 and abs(back[1] - lon) < 1e-9 and abs(back[2] - h) < 1e-4


def test_enu_axes_and_scale():
    f = geo.LocalFrame(35.7863, -78.6638, 75.0)
    assert all(abs(v) < 1e-6 for v in f.to_enu(35.7863, -78.6638, 75.0))
    e, n, u = f.to_enu(35.7863 + 0.001, -78.6638, 75.0)  # ~111 m north
    assert abs(e) < 0.01 and 110.0 < n < 112.0 and u < 0
    e, n, u = f.to_enu(35.7863, -78.6638 + 0.001, 75.0)  # ~90 m east at this latitude
    assert 89.0 < e < 91.5 and abs(n) < 0.01


def test_enu_inverse():
    f = geo.LocalFrame(35.7863, -78.6638, 75.0)
    for e, n, u in [(1234.5, -2345.6, 12.0), (-3000, 4000, -5)]:
        lat, lon, h = f.to_geodetic(e, n, u)
        e2, n2, u2 = f.to_enu(lat, lon, h)
        assert math.isclose(e, e2, abs_tol=1e-4) and math.isclose(n, n2, abs_tol=1e-4) and math.isclose(u, u2, abs_tol=1e-4)


def test_unreal_axes():
    assert geo.enu_to_unreal_cm(1, 2, 3) == (100.0, -200.0, 300.0)
    assert geo.heading_to_unreal_yaw(0) == -90.0      # north = -Y
    assert geo.heading_to_unreal_yaw(90) == 0.0       # east = +X
    assert geo.heading_to_unreal_yaw(180) == 90.0     # south = +Y


def test_polygon_helpers():
    sq = [(0, 0), (10, 0), (10, 10), (0, 10)]
    assert geo.polygon_area(sq) == 100
    assert geo.polygon_centroid(sq) == (5, 5)
    assert geo.point_in_polygon(5, 5, sq) and not geo.point_in_polygon(15, 5, sq)
    assert geo.bearing_deg((0, 0), (0, 10)) == 0 and geo.bearing_deg((0, 0), (10, 0)) == 90
    line = [(0, 0), (1, 0.01), (2, 0), (3, 5)]
    assert len(geo.simplify(line, 0.1)) == 3
