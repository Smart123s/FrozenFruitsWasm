#!/usr/bin/env python3
"""Fetch and verify the exact original installer for asset extraction. Never execute it."""
import argparse
import hashlib
import os
from pathlib import Path
import tempfile
from urllib.request import Request, urlopen

from downloads import ROOT, DOWNLOADS

INSTALLER_URL = DOWNLOADS['installer']['url']
INSTALLER_SHA256 = DOWNLOADS['installer']['sha256']
DEFAULT_INSTALLER = ROOT / DOWNLOADS['installer']['cache_path']


def verify_installer(path):
    path = Path(path)
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    if actual != INSTALLER_SHA256:
        raise ValueError(f'Unexpected installer SHA-256 for {path}: {actual}\n'
                         f'Expected Frozen Fruits 1.4.1: {INSTALLER_SHA256}. '
                         'The upstream file may have changed; extraction stopped.')
    return path


def ensure_installer(path=DEFAULT_INSTALLER, offline=False):
    path = Path(path).expanduser().resolve()
    if path.is_file():
        print(f'Using cached installer: {verify_installer(path)}', flush=True)
        return path
    if offline:
        raise FileNotFoundError(f'Installer not available offline: {path}')
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        print(f'Downloading original installer from {INSTALLER_URL}', flush=True)
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=path.name + '.', suffix='.part', delete=False) as target:
            temp = Path(target.name)
            with urlopen(Request(INSTALLER_URL, headers={'User-Agent': 'FrozenFruits-WASM-build/1.0'}), timeout=30) as response:
                while chunk := response.read(65536):
                    target.write(chunk)
        verify_installer(temp)
        os.replace(temp, path)
        print(f'Verified and cached: {path}', flush=True)
        return path
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--installer', type=Path, default=DEFAULT_INSTALLER)
    parser.add_argument('--offline', action='store_true')
    args = parser.parse_args()
    try:
        ensure_installer(args.installer, args.offline)
    except (OSError, ValueError) as exc:
        parser.exit(1, f'Installer: {exc}\n')
