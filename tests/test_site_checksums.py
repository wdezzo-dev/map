import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXCLUDED_TOP = {".git", "docs", "tests", "tools", ".superpowers"}
TEXT_SUFFIXES = {".js", ".css", ".json", ".html", ".md", ".txt"}


def published_files():
    for path in ROOT.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(ROOT)
        if rel.parts[0] in EXCLUDED_TOP:
            continue
        yield rel, path


class TestSiteChecksums(unittest.TestCase):
    def test_size_limits(self):
        total = 0
        for rel, path in published_files():
            size = path.stat().st_size
            total += size
            self.assertLess(size, 100_000_000, f"{rel} exceeds 100 MB")
        self.assertLess(total, 20_000_000, f"published total {total} bytes")

    def test_no_root_absolute_paths_in_text_files(self):
        for rel, path in published_files():
            if path.suffix not in TEXT_SUFFIXES:
                continue
            text = path.read_text(encoding="utf-8", errors="ignore")
            self.assertNotIn("/monthly/", text, str(rel))
            self.assertNotIn("/data/maps", text, str(rel))
            self.assertNotIn("pmtiles:///", text, str(rel))

    def test_no_personal_data_in_published_files(self):
        for rel, path in published_files():
            if path.suffix not in TEXT_SUFFIXES:
                continue
            text = path.read_text(encoding="utf-8", errors="ignore")
            self.assertNotIn("Owner Full Name", text, str(rel))
            self.assertNotIn("Phone / WhatsApp", text, str(rel))
        agents = json.loads((ROOT / "data" / "agents.json").read_text(encoding="utf-8"))
        self.assertEqual(len(agents["agents"]), 50)


if __name__ == "__main__":
    unittest.main()
