import hashlib
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
BUFF = pathlib.Path(r"C:\Users\wdezzo\Desktop\dashboard report\Report\full_dashboard - buff")

COPIES = {
    "js/maplibre-gl.js": "assets/monthly/libs/maplibre-gl.js",
    "css/maplibre-gl.css": "assets/monthly/libs/maplibre-gl.css",
    "js/pmtiles.js": "assets/monthly/libs/pmtiles.js",
    "js/mapbox-gl-rtl-text.js": "assets/monthly/libs/mapbox-gl-rtl-text.js",
    "js/agent-rules.js": "assets/monthly/js/agent-rules.js",
    "js/location-rules.js": "assets/monthly/js/location-rules.js",
    "js/map-rules.js": "assets/monthly/js/map-rules.js",
    "data/poi.pmtiles": "data/maps/poi.pmtiles",
    "data/sudan-states.geojson": "data/maps/sudan-states.geojson",
    "data/sudan.geojson": "data/maps/sudan.geojson",
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class TestScaffold(unittest.TestCase):
    def test_copied_files_exist_and_match_buff(self):
        for dest, src in COPIES.items():
            with self.subTest(dest=dest):
                self.assertTrue((ROOT / dest).is_file(), dest)
                self.assertEqual(digest(ROOT / dest), digest(BUFF / src), dest)

    def test_published_size_under_20mb(self):
        total = 0
        for path in ROOT.rglob("*"):
            if not path.is_file():
                continue
            rel = path.relative_to(ROOT).parts
            if rel[0] in {".git", "docs", "tests", "tools", ".superpowers"}:
                continue
            total += path.stat().st_size
        self.assertLess(total, 20_000_000, f"published size {total} bytes")


if __name__ == "__main__":
    unittest.main()
