import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
BUFF = pathlib.Path(r"C:\Users\wdezzo\Desktop\dashboard report\Report\full_dashboard - buff")

OLD_ATTRIBUTION = "© OpenStreetMap contributors · ODbL 1.0 · Geofabrik · VersaTiles (MIT) · CC0 icons · Synthetic agent pins, not surveyed"
NEW_ATTRIBUTION = "© OpenStreetMap contributors (ODbL) · OpenFreeMap/OpenMapTiles · HOT/HDX POI (ODbL) · geoBoundaries (CC BY 4.0)"

REPLACEMENTS = [
    ("'/monthly/map/style.json'", "'data/style.json'"),
    ("'/monthly/libs/mapbox-gl-rtl-text.js'", "'js/mapbox-gl-rtl-text.js'"),
    ("fetch('/data/maps/sudan.geojson')", "fetch('data/sudan.geojson')"),
    (OLD_ATTRIBUTION, NEW_ATTRIBUTION),
]


def normalize(text):
    return text.replace("\r\n", "\n")


class TestWorkspacePaths(unittest.TestCase):
    def test_only_planned_changes(self):
        source = normalize((BUFF / "assets" / "monthly" / "js" / "maplibre-workspace.js").read_text(encoding="utf-8"))
        expected = source
        for old, new in REPLACEMENTS:
            self.assertIn(old, expected, f"BUFF source missing expected string: {old[:60]}")
            expected = expected.replace(old, new)
        shipped = normalize((ROOT / "js" / "maplibre-workspace.js").read_text(encoding="utf-8"))
        self.assertEqual(shipped, expected)

    def test_no_root_absolute_paths(self):
        shipped = (ROOT / "js" / "maplibre-workspace.js").read_text(encoding="utf-8")
        self.assertNotIn("/monthly/", shipped)
        self.assertNotIn("/data/maps", shipped)


if __name__ == "__main__":
    unittest.main()
