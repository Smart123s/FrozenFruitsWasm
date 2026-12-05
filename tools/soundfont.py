#!/usr/bin/env python3
"""Obtain a local Windows DLS bank; it is never embedded in standalone HTML."""

import argparse
import hashlib
import os
import struct
import tempfile
from pathlib import Path
from urllib.request import Request, urlopen

from downloads import ROOT, DOWNLOADS

SOUNDFONT_URL = DOWNLOADS["soundfont"]["url"]
DEFAULT_SOUNDFONT = ROOT / DOWNLOADS["soundfont"]["cache_path"]
SOUNDFONT_SHA256 = DOWNLOADS["soundfont"]["sha256"]


def verify_soundfont(path, expected_sha256=SOUNDFONT_SHA256):
    path = Path(path).expanduser().resolve()
    if path.stat().st_size < 12:
        raise ValueError(f"Unexpected DLS size: {path}")
    data = path.read_bytes()
    if data[:4] != b"RIFF" or data[8:12] != b"DLS ":
        raise ValueError(
            "The downloaded file is not a RIFF DLS bank (possibly an HTML error page)."
        )
    end = struct.unpack_from("<I", data, 4)[0] + 8
    if end > len(data) or end < 12:
        raise ValueError("Truncated DLS bank.")
    p = 12
    tags = set()
    while p + 8 <= end:
        tag, size = struct.unpack_from("<4sI", data, p)
        nxt = p + 8 + size + (size & 1)
        if nxt > end:
            raise ValueError("Truncated DLS chunk.")
        tags.add(data[p + 8 : p + 12] if tag == b"LIST" and size >= 4 else tag)
        p = nxt
    if not {b"colh", b"lins", b"wvpl", b"ptbl"} <= tags:
        raise ValueError("Missing required DLS chunks.")
    digest = hashlib.sha256(data).hexdigest()
    if expected_sha256 and digest.lower() != expected_sha256.lower():
        raise ValueError(f"Sound bank SHA-256 mismatch: {digest}")
    print(f"DLS: {path.name}, {len(data)} bytes, SHA-256 {digest}", flush=True)
    return path


def ensure_soundfont(
    path=DEFAULT_SOUNDFONT, offline=False, expected_sha256=SOUNDFONT_SHA256
):
    path = Path(path).expanduser().resolve()
    if path.is_file():
        return verify_soundfont(path, expected_sha256)
    if offline:
        raise FileNotFoundError(f"No cached bank at {path}; supply your own gm.dls.")
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        print(f"Downloading external sound bank: {SOUNDFONT_URL}", flush=True)
        with tempfile.NamedTemporaryFile(
            dir=path.parent, suffix=".part", delete=False
        ) as out:
            temp = Path(out.name)
            with urlopen(
                Request(
                    SOUNDFONT_URL, headers={"User-Agent": "FrozenFruits-WASM-build/1.0"}
                ),
                timeout=30,
            ) as resp:
                while chunk := resp.read(65536):
                    out.write(chunk)
        verify_soundfont(temp, expected_sha256)
        os.replace(temp, path)
        return path
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--soundfont", type=Path, default=DEFAULT_SOUNDFONT)
    p.add_argument("--offline", action="store_true")
    p.add_argument(
        "--sha256",
        default=SOUNDFONT_SHA256,
        help="Expected bank digest (defaults to the pinned Windows GM16.DLS).",
    )
    a = p.parse_args()
    try:
        ensure_soundfont(a.soundfont, a.offline, a.sha256)
    except (OSError, ValueError) as e:
        p.exit(1, f"Sound bank: {e}\n")
