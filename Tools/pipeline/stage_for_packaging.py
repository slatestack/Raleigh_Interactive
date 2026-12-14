"""Copy the runtime JSON the game reads into Content/WolfpackCity/Data.

The editor reads data/processed directly; a packaged build cannot, so these
files are staged as non-UFS content (Config/DefaultGame.ini,
DirectoriesToAlwaysStageAsNonUFS). Run before packaging.
"""
from __future__ import annotations

import shutil
import sys

import config

RUNTIME_FILES = ["pois.json", "minimap.json", "origin.json"]


def main(argv=None) -> int:
    config.CONTENT_DATA.mkdir(parents=True, exist_ok=True)
    for name in RUNTIME_FILES:
        src = config.DATA_PROCESSED / name
        if src.exists():
            shutil.copy2(src, config.CONTENT_DATA / name)
            print(f"[stage] {src} -> {config.CONTENT_DATA / name}")
        else:
            print(f"[stage] skip missing {src}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
