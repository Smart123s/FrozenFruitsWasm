#!/usr/bin/env python3
"""Shared, text-only manifest for the two external binary downloads."""

import json
from pathlib import Path
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "downloads.json"
DOWNLOADS = json.loads(MANIFEST.read_text(encoding="utf-8"))

# Validate configuration before any network request or cache access.
for name in ("installer", "installer2", "soundfont"):
    entry = DOWNLOADS[name]
    url = urlsplit(entry["url"])
    if url.scheme != "https" or not url.netloc or url.username or url.password:
        raise ValueError(f"{MANIFEST}: {name} requires a public HTTPS URL")
    if not re.fullmatch(r"[0-9a-f]{64}", entry["sha256"]):
        raise ValueError(f"{MANIFEST}: invalid {name} SHA-256")
    path = Path(entry["cache_path"])
    if (
        path.is_absolute()
        or not path.parts
        or path.parts[0] != ".cache"
        or ".." in path.parts
        or len(path.parts) < 2
    ):
        raise ValueError(f"{MANIFEST}: {name} cache path must stay in .cache/")
