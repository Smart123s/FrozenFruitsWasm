#!/usr/bin/env python3
"""Check parent-repository provenance, generated layout and offline dependency seeding."""

import base64
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import slopgs
import soundfont


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


class SourceLayout(unittest.TestCase):
    def test_parent_index(self):
        entries = git("ls-files", "-s", "-z").decode().split("\0")
        gitlinks = []
        for entry in filter(None, entries):
            mode, oid, stage_path = entry.split(" ", 2)
            stage, name = stage_path.split("\t", 1)
            self.assertEqual(stage, "0")
            if mode == "160000":
                gitlinks.append((name, oid))
                continue
            self.assertFalse(
                name.startswith(
                    (".cache/", "assets/", "dist/", "third_party/", "slopgs/")
                ),
                name,
            )
            self.assertFalse(
                Path(name).suffix.lower()
                in {
                    ".png",
                    ".jpg",
                    ".exe",
                    ".dls",
                    ".wav",
                    ".mid",
                    ".wasm",
                    ".ogg",
                    ".flac",
                    ".m4a",
                    ".pdf",
                    ".zip",
                },
                name,
            )
            data = git("cat-file", "blob", oid)
            self.assertNotIn(b"\0", data, name)
            data.decode("utf-8")
        self.assertEqual(gitlinks, [("slopgs", slopgs.COMMIT)])
        for path in (
            ".cache/Fruits_setup.exe",
            ".cache/assets/midi/track02.mid",
            "dist/site/assets/game.wasm",
        ):
            self.assertTrue(git("check-ignore", path))

    def test_split_layout(self):
        site = ROOT / "dist/site"
        self.assertFalse((site / "third_party").exists())
        self.assertFalse((site / "wasm").exists())
        self.assertEqual(
            sorted(p.relative_to(site).as_posix() for p in site.rglob("*.wasm")),
            ["assets/game.wasm", "assets/msgs.wasm"],
        )
        config = json.loads(
            (site / "js/config.js")
            .read_text()
            .removeprefix("window.FROZEN_CONFIG=")
            .rstrip(";")
        )
        self.assertEqual(config["paths"]["gm.dls"], "assets/gm.dls")
        for key, rel in config["paths"].items():
            if key != "gm.dls":
                self.assertTrue((site / rel).is_file(), rel)
        for name in ("game.wasm", "msgs.wasm"):
            self.assertEqual((site / "assets" / name).read_bytes()[:4], b"\0asm")
        self.assertEqual(len(list((site / "assets/midi").glob("*.mid"))), 11)
        self.assertEqual(len(list((site / "assets/sfx").glob("*.wav"))), 12)
        self.assertFalse(any(site.rglob("*.ogg")))
        self.assertFalse(any(site.rglob("*.exe")))
        self.assertTrue((ROOT / ".cache/assets/levels/levels.bin").is_file())
        self.assertFalse((ROOT / "assets").exists())
        self.assertTrue((site / "favicon.png").is_file())
        self.assertEqual((site / "favicon.png").read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
        index_html = (site / "index.html").read_text(encoding="utf-8")
        self.assertIn(
            '<link rel="icon" type="image/png" href="favicon.png">',
            index_html,
        )
        head = git("rev-parse", "HEAD").decode().strip()
        self.assertIn(
            f'href="https://github.com/sloptainment/slopgs/tree/{slopgs.COMMIT}"',
            index_html,
        )
        self.assertNotIn("AI generated WASM port", index_html)
        self.assertIn("AI generated &middot;", index_html)
        self.assertIn("Source code on GitHub", index_html)
        self.assertIn(f'/commit/{head}"', index_html)
        self.assertIn(f">{head[:7]}</a>", index_html)
        self.assertNotIn("<!--__", index_html)
        if (site / "assets/gm.dls").is_file():
            soundfont.verify_soundfont(site / "assets/gm.dls")

    def test_standalone_layout(self):
        standalone = ROOT / "dist/standalone/index.html"
        if not standalone.is_file():
            self.skipTest("Standalone HTML not built (split-only build).")
        site = ROOT / "dist/site"
        html = standalone.read_text(encoding="utf-8")
        self.assertIn(
            '<link rel="icon" type="image/png" href="data:image/png;base64,', html
        )
        head = git("rev-parse", "HEAD").decode().strip()
        self.assertIn(
            f'href="https://github.com/sloptainment/slopgs/tree/{slopgs.COMMIT}"',
            html,
        )
        self.assertNotIn("AI generated WASM port", html)
        self.assertIn("AI generated &middot;", html)
        self.assertIn("Source code on GitHub", html)
        self.assertIn(f'/commit/{head}"', html)
        self.assertIn(f">{head[:7]}</a>", html)
        self.assertNotIn("<!--__", html)
        config = json.loads(
            html.split("window.FROZEN_CONFIG=", 1)[1].split(";</script>", 1)[0]
        )
        self.assertFalse(config["siteBank"])
        self.assertNotIn("gm.dls", config["embedded"])
        for name in ("game.wasm", "msgs.wasm"):
            self.assertEqual(
                base64.b64decode(config["embedded"][name]),
                (site / "assets" / name).read_bytes(),
            )

    def test_archive_seeding(self):
        # Construct a tiny ZIP with the minimal upstream build files.
        source = slopgs.verify_source()
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            archive = tmp / "source.zip"
            with zipfile.ZipFile(archive, "w") as z:
                for name in ("README.adoc", "src/wasm.c", "src/engine/voice.c"):
                    z.write(source / name, "upstream/" + name)
            checkout = slopgs.seed_archive(archive, tmp / "slopgs")
            self.assertFalse((checkout / ".git").exists())
            self.assertEqual(slopgs.verify_source(checkout), checkout)
            with self.assertRaises(ValueError):
                slopgs.seed_archive(archive, checkout)
            (checkout / "src/wasm.c").unlink()
            with self.assertRaises(ValueError):
                slopgs.verify_source(checkout)
            self.assertFalse((tmp / "wrong").exists())


if __name__ == "__main__":
    unittest.main()
