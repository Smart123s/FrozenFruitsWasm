#!/usr/bin/env python3
"""Exercise the downloader without fetching an executable from the internet."""

from pathlib import Path
import hashlib
import io
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import installer
from downloads import DOWNLOADS


class InstallerCache(unittest.TestCase):
    def test_download_cache_and_integrity(self):
        data = b"fixture bytes, not a Windows executable"
        self.assertEqual(installer.INSTALLER_URL, DOWNLOADS["installer"]["url"])
        self.assertEqual(installer.INSTALLER_SHA256, DOWNLOADS["installer"]["sha256"])
        self.assertEqual(
            installer.DEFAULT_INSTALLER,
            installer.ROOT / DOWNLOADS["installer"]["cache_path"],
        )
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(
                installer, "INSTALLER_SHA256", hashlib.sha256(data).hexdigest()
            ),
        ):
            path = Path(tmp) / "cache" / "Fruits_setup.exe"
            with patch.object(
                installer, "urlopen", return_value=io.BytesIO(data)
            ) as get:
                self.assertEqual(installer.ensure_installer(path), path)
                self.assertEqual(path.read_bytes(), data)
                self.assertEqual(
                    get.call_args.args[0].full_url, installer.INSTALLER_URL
                )
                self.assertEqual(installer.ensure_installer(path), path)
                get.assert_called_once()
            path.write_bytes(b"corrupt")
            with patch.object(installer, "urlopen") as get:
                with self.assertRaises(ValueError):
                    installer.ensure_installer(path)
                get.assert_not_called()
            path.unlink()
            with patch.object(
                installer, "urlopen", return_value=io.BytesIO(b"x" * len(data))
            ):
                with self.assertRaises(ValueError):
                    installer.ensure_installer(path)
                self.assertFalse(path.exists())
                self.assertEqual(list(path.parent.iterdir()), [])
            with patch.object(
                installer, "urlopen", side_effect=OSError("network unavailable")
            ):
                with self.assertRaises(OSError):
                    installer.ensure_installer(path)
                self.assertFalse(path.exists())
                self.assertEqual(list(path.parent.iterdir()), [])
            with patch.object(installer, "urlopen") as get:
                with self.assertRaises(FileNotFoundError):
                    installer.ensure_installer(path, offline=True)
                get.assert_not_called()


if __name__ == "__main__":
    unittest.main()
