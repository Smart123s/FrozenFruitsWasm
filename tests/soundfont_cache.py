#!/usr/bin/env python3
"""Validate the external DLS downloader without a network or proprietary bank."""

import hashlib, io, struct, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import soundfont
from downloads import DOWNLOADS


def chunk(tag, data):
    return tag + struct.pack("<I", len(data)) + data + b"\0" * (len(data) % 2)


FIXTURE = chunk(
    b"RIFF",
    b"DLS "
    + chunk(b"colh", struct.pack("<I", 0))
    + chunk(b"LIST", b"lins")
    + chunk(b"ptbl", struct.pack("<II", 8, 0))
    + chunk(b"LIST", b"wvpl"),
)


class DLSCache(unittest.TestCase):
    def test_download(self):
        self.assertEqual(soundfont.SOUNDFONT_URL, DOWNLOADS["soundfont"]["url"])
        self.assertEqual(soundfont.SOUNDFONT_SHA256, DOWNLOADS["soundfont"]["sha256"])
        self.assertNotIn("max_size", DOWNLOADS["soundfont"])
        self.assertEqual(
            soundfont.DEFAULT_SOUNDFONT,
            soundfont.ROOT / DOWNLOADS["soundfont"]["cache_path"],
        )
        digest = hashlib.sha256(FIXTURE).hexdigest()
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "windows/gm.dls"
            with patch.object(
                soundfont, "urlopen", return_value=io.BytesIO(FIXTURE)
            ) as get:
                self.assertEqual(
                    soundfont.ensure_soundfont(p, expected_sha256=digest), p
                )
                self.assertEqual(
                    soundfont.ensure_soundfont(p, offline=True, expected_sha256=digest),
                    p,
                )
                self.assertEqual(
                    get.call_args.args[0].full_url, soundfont.SOUNDFONT_URL
                )
                get.assert_called_once()
            with self.assertRaises(ValueError):
                soundfont.verify_soundfont(p, "0" * 64)
            with self.assertRaises(ValueError):
                soundfont.verify_soundfont(p)  # real-bank pin is the default
            p.unlink()
            with patch.object(
                soundfont,
                "urlopen",
                return_value=io.BytesIO(b"<html>Access denied</html>"),
            ):
                with self.assertRaises(ValueError):
                    soundfont.ensure_soundfont(p)
            self.assertFalse(p.exists())
            self.assertEqual(list(p.parent.iterdir()), [])
            with patch.object(soundfont, "urlopen", side_effect=OSError("offline")):
                with self.assertRaises(OSError):
                    soundfont.ensure_soundfont(p)
            self.assertEqual(list(p.parent.iterdir()), [])
            with self.assertRaises(FileNotFoundError):
                soundfont.ensure_soundfont(p, offline=True)


if __name__ == "__main__":
    unittest.main()
