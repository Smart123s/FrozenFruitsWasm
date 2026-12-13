#!/usr/bin/env python3
"""Build a native WASM standalone test page and/or a static website."""

import argparse
import base64
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from installer import DEFAULT_INSTALLER, DEFAULT_INSTALLER2, ensure_installer
from soundfont import (
    DEFAULT_SOUNDFONT,
    SOUNDFONT_SHA256,
    ensure_soundfont,
    verify_soundfont,
)
from slopgs import COMMIT, slopgs_source
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
GRAPHICS = (
    "tilemap.png",
    "tilemap2.png",
    "namescreen2.png",
    "background.png",
    "skull.png",
    "favicon.png",
    "favicon2.png",
)
VECTOR_GRAPHICS = (
    "tilemap.svg",
    "tilemap2.svg",
    "namescreen2.svg",
    "background.svg",
    "skull.svg",
)
HD_GRAPHICS = (
    "tilemap_hd.png",
    "tilemap2_hd.png",
    "background_hd.png",
    "skull_hd.png",
)
EFFECTS = tuple(
    n + ".wav"
    for n in (
        "bleep1",
        "bleep10",
        "bouncesound",
        "colorswitch",
        "coolfrau",
        "coolmann",
        "explosionbig",
        "explosionfeind",
        "explosionflyer",
        "flushsound",
        "tschirp",
        "woosh",
    )
)
MIDIS = tuple(f"track{i:02}.mid" for i in range(1, 12))
ASSETS = {
    **{n: f"assets/graphics/{n}" for n in GRAPHICS},
    **{n: f"assets/sfx/{n}" for n in EFFECTS},
    **{n: f"assets/midi/{n}" for n in MIDIS},
    "levels.bin": "assets/levels/levels.bin",
    "levels2.bin": "assets/levels/levels2.bin",
}
EXTRA_ORIGINAL = {
    "splashscreen.png": "assets/graphics/splashscreen.png",
    "splashscreen2.png": "assets/graphics/splashscreen2.png",
    "favicon.png": "assets/graphics/favicon.png",
    "favicon2.png": "assets/graphics/favicon2.png",
}
GAME1_MAP = {
    "tilemap.png": "tilemap.png",
    "background.png": "background.png",
    "skull.png": "skull.png",
    **{n: n for n in EFFECTS},
    **{n: n for n in MIDIS},
    "levels.bin": "levels.bin",
    "splashscreen.png": "splashscreen.png",
    "favicon.png": "favicon.png",
}
GAME2_MAP = {
    "tilemap.png": "tilemap2.png",
    "namescreen.png": "namescreen2.png",
    "levels.bin": "levels2.bin",
    "splashscreen.png": "splashscreen2.png",
    "favicon.png": "favicon2.png",
}


def run(cmd, **kwargs):
    return subprocess.run(cmd, check=True, cwd=ROOT, **kwargs)


def _extract_one(game_num, installer_path, mapping, args):
    all_files = {**ASSETS, **EXTRA_ORIGINAL}
    missing = any(not (CACHE / all_files[dest]).is_file() for dest in mapping.values())
    if args.refresh_assets or missing or not args.offline or installer_path.is_file():
        installer = ensure_installer(
            installer_path,
            args.offline,
            key="installer" if game_num == 1 else "installer2",
        )
    else:
        print(
            f"Offline: using existing extracted Frozen Fruits {game_num} assets.",
            flush=True,
        )
        installer = None
    if missing or args.refresh_assets:
        with tempfile.TemporaryDirectory() as d:
            run(
                [
                    sys.executable,
                    "tools/extract_assets.py",
                    str(installer),
                    "--game",
                    str(game_num),
                    "--out",
                    d,
                    "--offline",
                ]
            )
            for src_name, dest_name in mapping.items():
                target = CACHE / all_files[dest_name]
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(Path(d) / src_name, target)


def extract(args):
    _extract_one(1, args.installer, GAME1_MAP, args)
    _extract_one(2, args.installer2, GAME2_MAP, args)


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(data, bytes):
        path.write_bytes(data)
    else:
        path.write_text(data, encoding="utf-8")


def compile_engines(args, work):
    src = slopgs_source(args.offline, args.slopgs_archive)
    clang = os.environ.get("CLANG", "clang")
    game = work / "game.wasm"
    synth = work / "msgs.wasm"
    run(
        [
            clang,
            "--target=wasm32",
            "-O3",
            "-nostdlib",
            "-fno-builtin",
            "-Wl,--no-entry",
            "-Wl,--export-all",
            "-Wl,--initial-memory=262144",
            "-Wl,--max-memory=262144",
            "-o",
            str(game),
            "src/game/game.c",
        ]
    )
    run(
        [
            clang,
            "--target=wasm32",
            "-O2",
            "-nostdlib",
            "-fvisibility=hidden",
            "-Wall",
            "-Wextra",
            "-DRESAMPLE_FACTOR=1",
            f"-DSERVICE_BLOCK_FRAMES={args.service_block}",
            "-Wl,--no-entry",
            "-Wl,--export-dynamic",
            "-o",
            str(synth),
            str(src / "src/wasm.c"),
            *(str(p) for p in sorted((src / "src/engine").glob("*.c"))),
        ]
    )
    return game, synth, src


def read_asset(name, path):
    data = path.read_bytes()
    if name == "levels.bin":
        # Frozen Fruits 1.4.1 clears these tiles after reading its level resource.
        levels = bytearray(data)
        for column, row in (
            (9, 4), (9, 9), (19, 9), (15, 11), (15, 13),
            (17, 14), (5, 15), (17, 15), (19, 15),
        ):
            levels[38 * 481 + row * 24 + column] = 34
        return bytes(levels)
    return data


DEFAULT_REPO_URL = "https://github.com/Smart123s/FrozenFruitsWasm"
SLOPGS_REPO_URL = "https://github.com/sloptainment/slopgs"


def repo_url():
    server = os.environ.get("GITHUB_SERVER_URL", "").strip().rstrip("/")
    repo = os.environ.get("GITHUB_REPOSITORY", "").strip().strip("/")
    if server and repo:
        return f"{server}/{repo}"
    try:
        remote = subprocess.check_output(
            ["git", "-C", str(ROOT), "remote", "get-url", "origin"],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
        if remote.startswith("git@github.com:"):
            remote = "https://github.com/" + remote.removeprefix("git@github.com:")
        if remote.startswith(("https://", "http://")):
            return remote.removesuffix(".git")
    except (OSError, subprocess.CalledProcessError):
        pass
    return DEFAULT_REPO_URL


def repo_commit():
    try:
        return subprocess.check_output(
            ["git", "-C", str(ROOT), "rev-parse", "HEAD"],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        pass
    return os.environ.get("GITHUB_SHA", "").strip() or "unknown"


def package(args, game, synth, slopgs):
    web = ROOT / "src/web"
    repo = repo_url()
    commit = repo_commit()
    slopgs_url = (
        f"{SLOPGS_REPO_URL}/tree/{COMMIT}" if COMMIT != "unknown" else SLOPGS_REPO_URL
    )
    commit_html = (
        f'<a href="{repo}/commit/{commit}" target="_blank" rel="noopener noreferrer">{commit[:7]}</a>'
        if commit != "unknown"
        else "unknown"
    )
    page = (
        (web / "page.html")
        .read_text(encoding="utf-8")
        .replace("<!--__SLOPGS_URL__-->", slopgs_url)
        .replace("<!--__REPO_URL__-->", repo)
        .replace("<!--__COMMIT_HTML__-->", commit_html)
    )
    scripts = ("assets.js", "renderer.js", "music.js", "editor.js", "browser.js")
    hd_available = all((CACHE / "assets/hd" / n).is_file() for n in HD_GRAPHICS)
    sources = {
        **{n: CACHE / p for n, p in ASSETS.items()},
        **{n: web / "svg" / n for n in VECTOR_GRAPHICS},
        **({n: CACHE / "assets/hd" / n for n in HD_GRAPHICS} if hd_available else {}),
        "game.wasm": game,
        "msgs.wasm": synth,
        "slopgs-worker.js": web / "slopgs-worker.js",
    }
    paths = {
        **ASSETS,
        **{n: f"assets/vector/{n}" for n in VECTOR_GRAPHICS},
        **({n: f"assets/hd/{n}" for n in HD_GRAPHICS} if hd_available else {}),
        "game.wasm": "assets/game.wasm",
        "msgs.wasm": "assets/msgs.wasm",
        "slopgs-worker.js": "js/slopgs-worker.js",
        "gm.dls": "assets/gm.dls",
    }
    common = {
        "paths": paths,
        "effects": EFFECTS,
        "maxMidiBytes": max(sources[n].stat().st_size for n in MIDIS),
        "slopgsCommit": COMMIT,
        "serviceBlockFrames": args.service_block,
    }
    favicon = (CACHE / EXTRA_ORIGINAL["favicon.png"]).read_bytes()

    def config(data):
        return "window.FROZEN_CONFIG=" + json.dumps(data, separators=(",", ":")) + ";"

    if args.format in ("both", "standalone"):
        dest = ROOT / "dist/standalone"
        shutil.rmtree(dest, ignore_errors=True)
        embedded = {
            n: base64.b64encode(read_asset(n, p)).decode("ascii")
            for n, p in sources.items()
        }
        html = page.replace(
            "<!--__FAVICON__-->",
            '<link rel="icon" type="image/png" href="data:image/png;base64,'
            + base64.b64encode(favicon).decode("ascii")
            + '">',
        )
        html = html.replace(
            "<!--__STYLE__-->", "<style>" + (web / "style.css").read_text() + "</style>"
        )
        html = html.replace(
            "<!--__SCRIPTS__-->",
            "<script>"
            + config({**common, "siteBank": False, "embedded": embedded})
            + "</script>\n"
            + "\n".join(
                "<script>" + (web / n).read_text() + "</script>" for n in scripts
            ),
        )
        write(dest / "index.html", html)
        print(
            f"Standalone: {dest.relative_to(ROOT)}/index.html ({(dest / 'index.html').stat().st_size:,} bytes)",
            flush=True,
        )
    if args.format in ("both", "split"):
        # Clean build: never accidentally retain old OGGs or an unrequested DLS.
        dest = ROOT / "dist/site"
        shutil.rmtree(dest, ignore_errors=True)
        for n, p in sources.items():
            write(dest / paths[n], read_asset(n, p))
        for n in scripts:
            write(dest / "js" / n, (web / n).read_bytes())
        write(dest / "favicon.png", favicon)
        write(dest / "style.css", (web / "style.css").read_bytes())
        write(
            dest / "js/config.js",
            config({**common, "siteBank": True, "embedded": None}),
        )
        write(
            dest / "index.html",
            page.replace(
                "<!--__FAVICON__-->",
                '<link rel="icon" type="image/png" href="favicon.png">',
            )
            .replace("<!--__STYLE__-->", '<link rel="stylesheet" href="style.css">')
            .replace(
                "<!--__SCRIPTS__-->",
                "\n".join(
                    f'<script defer src="js/{n}"></script>'
                    for n in ("config.js", *scripts)
                ),
            ),
        )
        write(
            dest / "SLOPGS.adoc",
            "= SlopGS upstream information\n\nUpstream: https://github.com/sloptainment/slopgs\n\nCommit: "
            + COMMIT
            + "\n\n"
            + (slopgs / "README.adoc").read_text(),
        )
        if args.with_soundfont:
            bank = ensure_soundfont(
                args.soundfont or DEFAULT_SOUNDFONT, args.offline, args.soundfont_sha256
            )
            write(dest / paths["gm.dls"], bank.read_bytes())
        elif args.soundfont:
            bank = verify_soundfont(args.soundfont, args.soundfont_sha256)
            write(dest / paths["gm.dls"], bank.read_bytes())
        print(
            f"Static site: {dest.relative_to(ROOT)}/ ({sum(p.stat().st_size for p in dest.rglob('*') if p.is_file()):,} bytes)",
            flush=True,
        )


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--format", "--target", choices=("both", "standalone", "split"), default="both"
    )
    p.add_argument("--installer", type=Path, default=DEFAULT_INSTALLER)
    p.add_argument("--installer2", type=Path, default=DEFAULT_INSTALLER2)
    p.add_argument("--offline", action="store_true")
    p.add_argument(
        "--slopgs-archive",
        type=Path,
        help="Populate empty root slopgs/ from the exact upstream ZIP; no duplicate source tree",
    )
    p.add_argument("--refresh-assets", action="store_true")
    p.add_argument("--service-block", type=int, choices=(512, 1024), default=512)
    p.add_argument(
        "--with-soundfont",
        action="store_true",
        help="Opt in to download/cache and copy a DLS to the split site only",
    )
    p.add_argument(
        "--soundfont",
        type=Path,
        help="Copy a local DLS to the split site only; never embed in HTML",
    )
    p.add_argument(
        "--soundfont-sha256",
        default=SOUNDFONT_SHA256,
        help="Expected DLS SHA-256; defaults to the verified Windows/GM16 bank",
    )
    a = p.parse_args()
    a.installer = a.installer.expanduser().resolve()
    a.installer2 = a.installer2.expanduser().resolve()
    if a.format == "standalone" and (a.with_soundfont or a.soundfont):
        p.error(
            "The standalone HTML intentionally never embeds a DLS. Load it in the browser."
        )
    try:
        extract(a)
        with tempfile.TemporaryDirectory() as t:
            game, synth, src = compile_engines(a, Path(t))
            package(a, game, synth, src)
    except (
        OSError,
        ValueError,
        KeyError,
        zipfile.BadZipFile,
        subprocess.CalledProcessError,
    ) as e:
        p.exit(1, f"Build failed: {e}\n")


if __name__ == "__main__":
    main()
