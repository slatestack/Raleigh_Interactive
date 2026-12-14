import json

import build_web
import config
import geo

F = geo.LocalFrame(config.ORIGIN_LAT, config.ORIGIN_LON, 0.0)


def ll(e, n):
    lat, lon, _ = F.to_geodetic(e, n, 0.0)
    return [lon, lat]


def square(cx, cy, half):
    ring = [ll(cx - half, cy - half), ll(cx + half, cy - half), ll(cx + half, cy + half), ll(cx - half, cy + half)]
    return {"type": "Polygon", "coordinates": [ring + [ring[0]]]}


def feature(geom, **props):
    return {"type": "Feature", "geometry": geom, "properties": props}


def write(tmp, name, feats):
    (tmp / f"{name}.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}))


def build(tmp, monkeypatch):
    raw = tmp / "raw"
    raw.mkdir()
    write(raw, "building", [
        feature(square(25, -17, 5), names={"primary": "Memorial Belltower"}, height=35.0),
        feature(square(-600, 110, 30), names={"primary": "D. H. Hill Library"}, **{"class": "library"}),
        feature(square(200, 200, 8), num_floors=3),
        feature(square(300, 300, 1.5)),  # 9 m2: too small, skipped
    ])
    write(raw, "segment", [
        feature({"type": "LineString", "coordinates": [ll(-700, 60), ll(0, 0), ll(80, -60)]}, subtype="road", **{"class": "primary"}, names={"primary": "Hillsborough Street"}),
        feature({"type": "LineString", "coordinates": [ll(-650, 80), ll(-560, 80)]}, subtype="road", **{"class": "footway"}),
        feature({"type": "LineString", "coordinates": [ll(-700, -90), ll(-740, -95)]}, subtype="road", **{"class": "footway"}, names={"primary": "Free Expression Tunnel"}),
    ])
    write(raw, "land_use", [feature(square(-612, 76, 25), names={"primary": "The Brickyard"}, **{"class": "pedestrian"})])
    write(raw, "land_cover", [])
    write(raw, "water", [feature(square(-300, -300, 20), **{"class": "pond"})])
    write(raw, "place", [])
    monkeypatch.setattr(build_web, "RAW", str(raw))
    out = tmp / "campus.json"
    assert build_web.main(["--out", str(out)]) == 0
    return json.loads(out.read_text())


def test_layers(tmp_path, monkeypatch):
    d = build(tmp_path, monkeypatch)
    assert len(d["buildings"]) == 3
    heights = sorted(b["h"] for b in d["buildings"])
    assert heights[-1] == 35.0 and any(abs(h - 11.8) < 0.01 for h in heights)  # 3 floors -> 3*3.6+1
    kinds = {r["k"] for r in d["roads"]}
    assert {"road", "path"} <= kinds
    assert [r["w"] for r in d["roads"] if r.get("n") == "Hillsborough Street"][0] == 13
    assert {a["k"] for a in d["areas"]} == {"plaza", "water"}
    # paths are drawn under roads
    order = [r["k"] for r in d["roads"]]
    assert order.index("path") < order.index("road")


def test_coordinates_are_local_metres(tmp_path, monkeypatch):
    d = build(tmp_path, monkeypatch)
    bell = next(b for b in d["buildings"] if b["n"] == "Memorial Belltower")
    xs, ys = bell["p"][0::2], bell["p"][1::2]
    assert abs(sum(xs) / len(xs) - 25) < 0.5 and abs(sum(ys) / len(ys) + 17) < 0.5


def test_landmarks_resolve_and_spawn_outside(tmp_path, monkeypatch):
    d = build(tmp_path, monkeypatch)
    lm = {l["id"]: l for l in d["landmarks"]}
    assert lm["belltower"]["src"] == "building"
    assert lm["brickyard"]["src"] == "area"
    assert lm["free_expression_tunnel"]["src"] == "path"
    assert lm["talley"]["src"] == "fallback"
    lib = lm["dh_hill"]
    assert lib["src"] == "building"
    # the library footprint is x -630..-570, y 80..140: the spawn must be outside it
    assert not (-630 <= lib["sx"] <= -570 and 80 <= lib["sy"] <= 140)
    for l in d["landmarks"]:
        assert 0 <= l["heading"] < 360
