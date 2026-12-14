"""Shared configuration for the Wolfpack City map-data pipeline."""
from __future__ import annotations

from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_RAW = REPO_ROOT / "data" / "raw"          # downloads (git-ignored)
RAW_DIR = str(DATA_RAW)
PIPELINE_DIR = Path(__file__).resolve().parent
LANDMARKS_FILE = PIPELINE_DIR / "landmarks.json"

# World origin: the Memorial Belltower. The game's map is in metres east/north of here.
ORIGIN_LAT = 35.786290
ORIGIN_LON = -78.663780

# Area the game builds (south, west, north, east): NC State main campus from
# Hillsborough Street to Western Boulevard, Gorman Street to Pullen Park (~3 x 1.9 km).
GAME_BBOX = (35.7760, -78.6900, 35.7930, -78.6560)
