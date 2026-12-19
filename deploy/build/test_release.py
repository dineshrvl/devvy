"""Release versions and update.json (version.py, publish.py).   python3 -m unittest deploy/build/test_release.py"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import publish  # noqa: E402
import version  # noqa: E402


class Versions(unittest.TestCase):
    def test_build_numbers_from_both_tag_styles(self):
        self.assertEqual(version.build_of("v2.0.0-build.23"), 23)
        self.assertEqual(version.build_of("v2.0.24"), 24)
        self.assertEqual(version.build_of("v2.1.31"), 31)
        for other in ("engine-macos", "engine-v2.0.0", "v2.0", "2.0.5", "v2.0.0-rc.1"):
            self.assertEqual(version.build_of(other), 0, other)

    def test_next_build_never_goes_back(self):
        self.assertEqual(version.next_build(["v2.0.0-build.23", "engine-macos", "v2.0.0-build.9"]), 24)
        self.assertEqual(version.next_build(["v2.0.0-build.23", "v2.0.24"]), 25)
        self.assertEqual(version.next_build([]), 1)


class UpdateJson(unittest.TestCase):
    def test_lists_each_installer_with_its_checksum(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d)
            (out / "Devvy-Studio_x64-setup.exe").write_bytes(b"exe")
            (out / "Devvy-Studio_amd64.deb").write_bytes(b"deb")
            (out / "devvy.vsix").write_bytes(b"vsix")
            m = publish.update_manifest(out, "o/r", "2.0.24", "v2.0.24", "New", "2026-12-11")
        self.assertEqual(m["version"], "2.0.24")
        self.assertEqual(m["url"], "https://github.com/o/r/releases/tag/v2.0.24")
        self.assertEqual(sorted(m["platforms"]), ["linux-x64", "windows-x64"])
        w = m["platforms"]["windows-x64"]
        self.assertEqual(w["url"], "https://github.com/o/r/releases/download/v2.0.24/Devvy-Studio_x64-setup.exe")
        self.assertEqual(w["sha256"], __import__("hashlib").sha256(b"exe").hexdigest())
        self.assertEqual(w["size"], 3)
        json.dumps(m)

    def test_whats_new_is_the_newest_section(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "WHATSNEW.md"
            p.write_text("# What's new\n\n<!-- ## not this -->\n\n## 2026-12-10.6 — Speed test\n\n- **A.** One\n- B\n\n## 2026-12-09 — Older\n\n- C\n")
            self.assertEqual(publish.whats_new(p), "Speed test\n\n- **A.** One\n- B")
            self.assertEqual(publish.whats_new(Path(d) / "missing.md"), "")

    def test_the_desktop_release_reads_the_desktop_notes_not_the_extensions(self):
        """The two lines keep separate release notes: desktop/WHATSNEW.md feeds update.json."""
        self.assertEqual(publish.WHATS_NEW, publish.ROOT / "desktop" / "WHATSNEW.md")
        self.assertTrue(publish.WHATS_NEW.is_file())
        self.assertTrue(publish.whats_new())
        ext = (publish.ROOT / "extension" / "WHATSNEW.md").read_text(encoding="utf-8")
        self.assertNotIn("thedevvy.com", ext)


if __name__ == "__main__":
    unittest.main()
