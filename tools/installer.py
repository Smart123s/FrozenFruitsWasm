#!/usr/bin/env python3
"""Fetch and verify the exact original installer for asset extraction. Never execute it."""

import argparse
import hashlib
import os
from pathlib import Path
import tempfile
from urllib.request import Request, urlopen

from downloads import ROOT, DOWNLOADS

INSTALLER_URL = DOWNLOADS["installer"]["url"]
INSTALLER_SHA256 = DOWNLOADS["installer"]["sha256"]
DEFAULT_INSTALLER = ROOT / DOWNLOADS["installer"]["cache_path"]
INSTALLER2_URL = DOWNLOADS["installer2"]["url"]
INSTALLER2_SHA256 = DOWNLOADS["installer2"]["sha256"]
DEFAULT_INSTALLER2 = ROOT / DOWNLOADS["installer2"]["cache_path"]


def _spec(key):
    if key == "installer":
        return INSTALLER_URL, INSTALLER_SHA256, "Frozen Fruits 1.4.1"
    if key == "installer2":
        return INSTALLER2_URL, INSTALLER2_SHA256, "Frozen Fruits 2"
    raise KeyError(f"Unknown installer key: {key}")


def verify_installer(path, key="installer"):
    path = Path(path)
    _, expected_sha, label = _spec(key)
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    if actual != expected_sha:
        raise ValueError(
            f"Unexpected installer SHA-256 for {path}: {actual}\n"
            f"Expected {label}: {expected_sha}. "
            "The upstream file may have changed; extraction stopped."
        )
    return path


def ensure_installer(path=DEFAULT_INSTALLER, offline=False, key="installer"):
    path = Path(path).expanduser().resolve()
    url, _, _ = _spec(key)
    if path.is_file():
        print(f"Using cached installer: {verify_installer(path, key)}", flush=True)
        return path
    if offline:
        raise FileNotFoundError(f"Installer not available offline: {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        print(f"Downloading original installer from {url}", flush=True)
        with tempfile.NamedTemporaryFile(
            dir=path.parent, prefix=path.name + ".", suffix=".part", delete=False
        ) as target:
            temp = Path(target.name)
            with urlopen(
                Request(url, headers={"User-Agent": "FrozenFruits-WASM-build/1.0"}),
                timeout=30,
            ) as response:
                while chunk := response.read(65536):
                    target.write(chunk)
        verify_installer(temp, key)
        os.replace(temp, path)
        print(f"Verified and cached: {path}", flush=True)
        return path
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--installer", type=Path, default=None)
    parser.add_argument("--installer2", type=Path, default=None)
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    try:
        if args.installer is not None:
            ensure_installer(args.installer, args.offline, "installer")
        elif args.installer2 is not None:
            ensure_installer(args.installer2, args.offline, "installer2")
        else:
            ensure_installer(DEFAULT_INSTALLER, args.offline, "installer")
            ensure_installer(DEFAULT_INSTALLER2, args.offline, "installer2")
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Installer: {exc}\n")
