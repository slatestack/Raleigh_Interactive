"""Shared configuration for the Wolfpack City data pipeline.

Every value that ties the game world to the real world lives here, so the
pipeline, the editor scripts and the C++ settings (Config/DefaultGame.ini,
[/Script/WolfpackCity.WolfProjectSettings]) agree on one origin.
"""
from __future__ import annotations

from pathlib import Path

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_RAW = REPO_ROOT / "data" / "raw"
DATA_PROCESSED = REPO_ROOT / "data" / "processed"
PIPELINE_DIR = Path(__file__).resolve().parent
LANDMARKS_FILE = PIPELINE_DIR / "landmarks.json"
CONTENT_DATA = REPO_ROOT / "Content" / "WolfpackCity" / "Data"

RAW_OSM = DATA_RAW / "osm_ncstate.json"
RAW_DEM = DATA_RAW / "dem_hero_4326.tif"

# ---------------------------------------------------------------------------
# World origin: the Memorial Belltower.
# Latitude/longitude are the plan's value (verify in OSM; build_geojson.py
# reports the OSM position of the Belltower and the offset from this origin).
# Height is WGS84 *ellipsoidal* height in metres, because that is what Cesium
# uses. fetch_lidar.py measures the ground here and writes origin.json.
# ---------------------------------------------------------------------------
ORIGIN_LAT = 35.786290
ORIGIN_LON = -78.663780
ORIGIN_HEIGHT_DEFAULT = 75.0

# NAVD88 (what USGS 3DEP and NC lidar report) -> WGS84 ellipsoid.
# Ellipsoidal h = orthometric H + N. GEOID18 N at Raleigh is about -33 m.
# Refine with NOAA's GEOID18 calculator for the Belltower if sub-metre vertical
# accuracy matters; horizontal accuracy is not affected.
GEOID_UNDULATION_M = -33.0

# ---------------------------------------------------------------------------
# Areas (south, west, north, east) in degrees
# ---------------------------------------------------------------------------
# NC State main campus + Centennial Campus, plus Carter-Finley, the Arboretum
# and Pullen Park from the landmark registry.
CAMPUS_BBOX = (35.7540, -78.7260, 35.8060, -78.6500)

# Phase 1-4 hero zone: Belltower, Hillsborough Street strip, Free Expression
# Tunnel, D. H. Hill Library, the Brickyard, Talley Student Union.
# This is the box the lidar heightmap covers; the exact hero-zone polygon is a
# Phase 4 deliverable.
HERO_BBOX = (35.7800, -78.6830, 35.7920, -78.6560)

# Heightmap grid spacing (metres). 1 m matches the 3DEP 1 m DEM.
HEIGHTMAP_RESOLUTION_M = 1.0

# Overpass endpoints, tried in order.
OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

# USGS 3DEP seamless DEM image service (1/3 arc-second, and 1 m where available).
USGS_3DEP_EXPORT = (
    "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/"
    "ImageServer/exportImage"
)

USER_AGENT = "WolfpackCity-pipeline/0.1 (personal game project)"
