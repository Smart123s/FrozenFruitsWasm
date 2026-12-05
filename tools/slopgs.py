#!/usr/bin/env python3
"""Resolve the root SlopGS submodule, or seed its build sources from an upstream ZIP."""

import argparse
from pathlib import Path
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "slopgs"


def pinned_commit():
    for cmd in (
        ["git", "-C", str(ROOT), "rev-parse", ":slopgs"],
        ["git", "-C", str(SOURCE), "rev-parse", "HEAD"],
    ):
        try:
            return subprocess.check_output(
                cmd, text=True, stderr=subprocess.DEVNULL
            ).strip()
        except (OSError, subprocess.CalledProcessError):
            pass
    return "unknown"


COMMIT = pinned_commit()


def verify_source(root=SOURCE):
    root = Path(root)
    if (root / ".git").exists() and COMMIT != "unknown":
        head = subprocess.check_output(
            ["git", "-C", str(root), "rev-parse", "HEAD"], text=True
        ).strip()
        if head != COMMIT:
            raise ValueError(f"SlopGS checkout is {head}, expected {COMMIT}")
    if not (root / "src/wasm.c").is_file():
        raise ValueError(f"Missing SlopGS source files in {root}")
    if not any((root / "src/engine").glob("*.c")):
        raise ValueError(f"Missing SlopGS engine sources in {root}")
    return root


def seed_archive(archive, root=SOURCE):
    root = Path(root)
    if root.exists() and any(root.iterdir()):
        raise ValueError(
            f"{root} is not empty. Refusing to overwrite an existing checkout."
        )
    with zipfile.ZipFile(archive) as z:
        candidates = [
            p for p in z.namelist() if p == "src/wasm.c" or p.endswith("/src/wasm.c")
        ]
        if len(candidates) != 1:
            raise ValueError("Expected one SlopGS source tree in the upstream ZIP.")
        prefix = candidates[0][: -len("src/wasm.c")]
        for info in z.infolist():
            if info.is_dir() or not info.filename.startswith(prefix):
                continue
            rel = info.filename[len(prefix) :]
            if not rel or Path(rel).is_absolute() or ".." in Path(rel).parts:
                continue
            dest = root / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(z.read(info.filename))
    print(f"Populated {root} from archive; no Git objects in ZIP.", flush=True)
    return verify_source(root)


def slopgs_source(offline=False, archive=None):
    if archive:
        if not SOURCE.exists() or not any(SOURCE.iterdir()):
            seed_archive(archive)
        else:
            print("SlopGS is already populated; verifying existing source.", flush=True)
    if not (SOURCE / "src/wasm.c").is_file():
        if offline:
            raise FileNotFoundError(
                "SlopGS is missing. Initialize the submodule or pass --slopgs-archive with the upstream ZIP."
            )
        subprocess.run(
            ["git", "submodule", "update", "--init", "--recursive", "slopgs"],
            cwd=ROOT,
            check=True,
        )
    result = verify_source()
    if not (SOURCE / ".git").exists():
        print(
            "Using archive sources in slopgs/ (not an initialized Git checkout).",
            flush=True,
        )
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--archive", type=Path)
    p.add_argument("--offline", action="store_true")
    a = p.parse_args()
    try:
        slopgs_source(a.offline, a.archive)
    except (
        OSError,
        ValueError,
        KeyError,
        zipfile.BadZipFile,
        subprocess.CalledProcessError,
    ) as e:
        p.exit(1, f"SlopGS: {e}\n")
