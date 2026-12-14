"""End-to-end test of build_geojson.py (and the heightmap path) on a synthetic OSM extract."""
import json
import math

import numpy as np
import pytest

import build_geojson
import fetch_lidar
import geo

O_LAT, O_LON = 35.786290, -78.663780
FRAME = geo.LocalFrame(O_LAT, O_LON, 75.0)


def ll(e, n):
    lat, lon, _ = FRAME.to_geodetic(e, n, 0.0)
    return {"lat": lat, "lon": lon}


def way(i, tags, pts, closed=False, node_ids=None):
    geom = [ll(*p) for p in pts]
    nodes = node_ids or list(range(i * 100, i * 100 + len(pts)))
    if closed:
        geom.append(geom[0])
        nodes = nodes + [nodes[0]]
    return {"type": "way", "id": i, "tags": tags, "geometry": geom, "nodes": nodes}


def node(i, tags, e, n):
    return {"type": "node", "id": i, "tags": tags, **ll(e, n)}


def square(cx, cy, r):
    return [(cx - r, cy - r), (cx + r, cy - r), (cx + r, cy + r), (cx - r, cy + r)]


@pytest.fixture
def osm():
    els = [
        node(1, {"man_made": "tower", "name": "Memorial Belltower"}, 0, 0),
        way(2, {"highway": "footway"}, [(-60, -20), (60, -20)]),
        way(3, {"building": "university", "name": "D. H. Hill Jr. Library", "building:levels": "10"},
            square(-550, 90, 40), closed=True),
        way(4, {"building": "university", "name": "Talley Student Union", "height": "25 m"},
            square(-1050, -230, 50), closed=True),
        way(5, {"highway": "footway"}, [(-1200, -320), (-900, -320)]),
        way(6, {"highway": "pedestrian", "area": "yes", "name": "The Brickyard"}, square(-575, -5, 45), closed=True),
        way(7, {"building": "yes"}, square(300, 300, 10), closed=True),
        # Hillsborough Street with Pullen Rd at x=50 and Oberlin Rd at x=400
        way(10, {"highway": "primary", "name": "Hillsborough Street", "lanes": "4"},
            [(-300, 160), (50, 170), (200, 175), (400, 180)], node_ids=[1000, 1001, 1002, 1003]),
        way(11, {"highway": "secondary", "name": "Pullen Road"}, [(50, 170), (60, 0)], node_ids=[1001, 1100]),
        way(12, {"highway": "secondary", "name": "Oberlin Road"}, [(400, 180), (420, 400)], node_ids=[1003, 1200]),
        way(13, {"highway": "footway", "footway": "sidewalk"}, [(-300, 150), (450, 165)]),
        node(20, {"natural": "tree", "species": "Quercus phellos"}, 10, 10),
        node(21, {"amenity": "bench"}, 12, 10),
        node(22, {"highway": "street_lamp"}, 14, 10),
        node(23, {"highway": "bus_stop", "name": "Hillsborough St at Belltower"}, 30, 150),
        {"type": "relation", "id": 30, "tags": {"type": "multipolygon", "building": "yes", "name": "Courtyard Hall"},
         "members": [
             {"type": "way", "role": "outer", "geometry": [ll(*p) for p in [(500, 0), (560, 0), (560, 60)]]},
             {"type": "way", "role": "outer", "geometry": [ll(*p) for p in [(560, 60), (500, 60), (500, 0)]]},
             {"type": "way", "role": "inner", "geometry": [ll(*p) for p in [(520, 20), (540, 20), (540, 40), (520, 40), (520, 20)]]},
         ]},
    ]
    return {"elements": els, "osm3s": {"timestamp_osm_base": "2026-12-01T00:00:00Z"}}


def run(tmp_path, osm, extra_args=()):
    raw = tmp_path / "osm.json"
    raw.write_text(json.dumps(osm))
    out = tmp_path / "processed"
    out.mkdir(exist_ok=True)
    rc = build_geojson.main(["--osm", str(raw), "--out", str(out), *extra_args])
    assert rc == 0
    return out


def test_layers(tmp_path, osm):
    out = run(tmp_path, osm)
    roads = json.loads((out / "roads.geojson").read_text())
    assert roads["wolf"]["frame"] == "local_enu"
    hb = [f for f in roads["features"] if f["properties"]["name"] == "Hillsborough Street"][0]
    assert hb["properties"]["class"] == "road" and math.isclose(hb["properties"]["width_m"], 13.2)
    assert "nodes" not in hb["properties"]
    x0, y0 = hb["geometry"]["coordinates"][0][:2]
    assert abs(x0 + 300) < 0.02 and abs(y0 - 160) < 0.02  # ENU round-trip through lat/lon

    b = {f["properties"]["name"]: f for f in json.loads((out / "buildings.geojson").read_text())["features"]}
    assert b["D. H. Hill Jr. Library"]["properties"]["height_m"] == 35.0
    assert b["Talley Student Union"]["properties"]["height_m"] == 25.0
    assert len(b["Courtyard Hall"]["geometry"]["coordinates"]) == 2  # outer + hole

    areas = json.loads((out / "areas.geojson").read_text())["features"]
    assert any(a["properties"]["name"] == "The Brickyard" and a["properties"]["kind"] == "plaza" for a in areas)

    props = json.loads((out / "props.geojson").read_text())["features"]
    kinds = sorted(p["properties"]["kind"] for p in props)
    assert kinds == ["bench", "bus_stop", "lamp", "tree"]


def test_pois(tmp_path, osm):
    out = run(tmp_path, osm)
    doc = json.loads((out / "pois.json").read_text())
    pois = {p["id"]: p for p in doc["pois"]}
    assert len(pois) == 17
    for key in ("id", "name", "lat", "lon", "elevation_m", "area", "priority", "spawn_yaw"):
        assert key in pois["belltower"]

    bt = pois["belltower"]
    assert bt["source"] == "osm" and bt["spawn_rule"] == "nearest_path"
    assert abs(bt["y_m"] + 20) < 0.1          # snapped onto the footway south of the tower
    assert abs(bt["spawn_yaw"]) < 1.0 or abs(bt["spawn_yaw"] - 360) < 1.0  # facing north at the tower

    lib = pois["dh_hill"]
    assert lib["source"] == "osm" and lib["osm_ref"] == "way/3"
    assert lib["spawn_rule"] == "outside_footprint"
    assert not geo.point_in_polygon(lib["x_m"], lib["y_m"], square(-550, 90, 40))

    talley = pois["talley"]
    assert talley["spawn_rule"] == "nearest_path" and abs(talley["y_m"] + 320) < 0.1
    assert abs(talley["spawn_yaw"] - 0.0) < 30 or talley["spawn_yaw"] > 330

    assert pois["brickyard"]["source"] == "osm"
    strip = pois["hillsborough_strip"]
    assert strip["source"] == "osm" and "path_m" in strip
    assert abs(strip["path_m"][0][0] - 50) < 0.1 and abs(strip["path_m"][-1][0] - 400) < 0.1
    assert 60 < strip["spawn_yaw"] < 120  # facing east along the street

    assert pois["hunt"]["source"] == "fallback" and pois["hunt"]["elevation_m"] is None

    manifest = json.loads((out / "manifest.json").read_text())
    assert manifest["counts"]["buildings"] == 4
    mm = json.loads((out / "minimap.json").read_text())
    assert mm["buildings"] and mm["roads"] and len(mm["pois"]) == 17


def test_heightmap_roundtrip_and_dem(tmp_path, osm):
    # Build a synthetic tilted DEM and push it through the same export as fetch_lidar.main.
    grid = fetch_lidar.plan_grid(FRAME, (35.7850, -78.6660, 35.7875, -78.6620), 2.0)
    assert grid["cols"] in fetch_lidar.LANDSCAPE_SIZES and grid["rows"] in fetch_lidar.LANDSCAPE_SIZES
    lat, lon, u0 = fetch_lidar.grid_latlon(FRAME, grid, step=16)
    # Exactness of the densified lattice vs direct conversion at a random point.
    r, c = 37, 101
    x = grid["x_min_m"] + c * grid["resolution_m"]
    y = grid["y_max_m"] - r * grid["resolution_m"]
    la, lo, _ = FRAME.to_geodetic(x, y, 0.0)
    assert abs(lat[r, c] - la) < 1e-8 and abs(lon[r, c] - lo) < 1e-8

    x_m = grid["x_min_m"] + np.arange(grid["cols"]) * grid["resolution_m"]
    z = np.tile(x_m * 0.02, (grid["rows"], 1)) + u0  # 2% slope rising eastward
    from PIL import Image
    z_min, z_max = float(np.floor(z.min())), float(np.ceil(z.max()))
    img = np.round((z - z_min) / (z_max - z_min) * 65535).astype(np.uint16)
    out = tmp_path / "processed"
    out.mkdir()
    Image.fromarray(img).save(out / "heightmap_hero.png")
    meta = dict(grid, png="heightmap_hero.png", z_min_m=z_min, z_max_m=z_max)
    (out / "heightmap_hero.json").write_text(json.dumps(meta))
    s = fetch_lidar.HeightmapSampler.load(out / "heightmap_hero.json")
    assert abs(s.sample_enu(100.0, 0.0) - 2.0) < 0.02
    assert s.sample_enu(1e6, 0) is None

    out2 = run(tmp_path, osm)
    pois = {p["id"]: p for p in json.loads((out2 / "pois.json").read_text())["pois"]}
    assert pois["belltower"]["elevation_m"] is not None
    assert abs(pois["belltower"]["z_m"] - 0.0) < 0.05

    vals = fetch_lidar.unreal_import_values(grid, z_min, z_max)
    assert vals["location_cm"][0] == grid["x_min_m"] * 100 and vals["location_cm"][1] == -grid["y_max_m"] * 100


def test_length_parsing():
    p = build_geojson.parse_length_m
    assert p("12") == 12 and p("12 m") == 12 and p("12.5m") == 12.5
    assert abs(p("40'") - 12.192) < 1e-6 and abs(p("10 ft") - 3.048) < 1e-6
    assert abs(p("12'6\"") - 3.81) < 1e-6 and p("tall") is None and p("3;4") == 3
