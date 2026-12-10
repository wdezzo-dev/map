import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
BUFF = pathlib.Path(r"C:\Users\wdezzo\Desktop\dashboard report\Report\full_dashboard - buff")

OLD_ATTRIBUTION = "© OpenStreetMap contributors · ODbL 1.0 · Geofabrik · VersaTiles (MIT) · CC0 icons · Synthetic agent pins, not surveyed"
NEW_ATTRIBUTION = "© OpenStreetMap contributors (ODbL) · OpenFreeMap/OpenMapTiles · HOT/HDX POI (ODbL) · geoBoundaries (CC BY 4.0)"

ERROR_HOOK_ANCHOR = "    map.on('zoomend', updateZoomLevel);\n    map.on('moveend', updateZoomLevel);\n    return true;"
ERROR_HOOK_REPLACEMENT = ("    map.on('zoomend', updateZoomLevel);\n    map.on('moveend', updateZoomLevel);\n"
                         "    map.on('error', function (e) { if (typeof options.onError === 'function') { try { options.onError(e); } catch (err) { /* ignore */ } } });\n    return true;")

REPLACEMENTS = [
    ("'/monthly/map/style.json'", "'data/style.json'"),
    ("'/monthly/libs/mapbox-gl-rtl-text.js'", "'js/mapbox-gl-rtl-text.js'"),
    ("fetch('/data/maps/sudan.geojson')", "fetch('data/sudan.geojson')"),
    (OLD_ATTRIBUTION, NEW_ATTRIBUTION),
    # Final-review fix: Bright glyphs serve "Noto Sans Regular", not the
    # Shortbread-era "noto_sans_regular" (cluster count labels 404'd).
    ("['noto_sans_regular']", "['Noto Sans Regular']"),
    # Final-review fix: surface basemap failures via options.onError.
    (ERROR_HOOK_ANCHOR, ERROR_HOOK_REPLACEMENT),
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
