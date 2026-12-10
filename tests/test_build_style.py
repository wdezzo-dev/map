import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
STYLE = ROOT / "data" / "style.json"


class TestBuildStyle(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = STYLE.read_text(encoding="utf-8")
        cls.style = json.loads(cls.raw)
        cls.layers = {l["id"]: l for l in cls.style["layers"]}

    def test_bright_poi_layers_removed(self):
        for layer_id in ("poi_r1", "poi_r7", "poi_r20", "poi_transit"):
            self.assertNotIn(layer_id, self.layers)

    def test_basemap_source_is_openfreemap_bright(self):
        self.assertEqual(self.style["sources"]["openmaptiles"]["url"],
                         "https://tiles.openfreemap.org/planet")
        self.assertTrue(self.style["glyphs"].startswith("https://tiles.openfreemap.org/fonts/"))
        self.assertTrue(str(self.style["sprite"]).startswith("https://"))

    def test_poi_source_and_layers(self):
        self.assertEqual(self.style["sources"]["hdx-poi"]["url"], "pmtiles://data/poi.pmtiles")
        for layer_id in ("hdx-poi-essential", "hdx-poi-shops"):
            self.assertIn(layer_id, self.layers)
            self.assertEqual(self.layers[layer_id]["source"], "hdx-poi")
            self.assertEqual(self.layers[layer_id]["source-layer"], "points_of_interest")
        self.assertEqual(self.style["sources"]["sudan-states"]["data"], "data/sudan-states.geojson")

    def test_state_layers(self):
        for layer_id in ("boundary-state-fill", "boundary-state:outline", "boundary-state"):
            self.assertIn(layer_id, self.layers)
            self.assertEqual(self.layers[layer_id]["source"], "sudan-states")
        label = self.layers["label-boundary-state"]
        self.assertEqual(label["source"], "sudan-states")
        self.assertIn("shapeName", json.dumps(label["layout"]))

    def test_workspace_queried_layers_exist(self):
        for layer_id in ("hdx-poi-essential", "hdx-poi-shops", "label-boundary-state"):
            self.assertIn(layer_id, self.layers)

    def test_workspace_fonts_exist_in_style(self):
        # Every text-font the workspace JS injects must be served by the
        # style's glyphs endpoint (Bright uses spaced names: "Noto Sans Regular").
        style_fonts = set()
        for layer in self.style["layers"]:
            for font in layer.get("layout", {}).get("text-font") or []:
                style_fonts.add(font)
        workspace_js = (ROOT / "js" / "maplibre-workspace.js").read_text(encoding="utf-8")
        import re
        used = set(re.findall(r"'text-font':\s*\[([^\]]+)\]", workspace_js))
        flat = set()
        for chunk in used:
            flat.update(re.findall(r"'([^']+)'", chunk))
        self.assertTrue(flat, "no text-font found in workspace JS")
        for font in flat:
            self.assertIn(font, style_fonts, f"workspace uses font {font!r} not in style {style_fonts}")

    def test_no_root_absolute_urls(self):
        self.assertNotIn('"/data/', self.raw)
        self.assertNotIn('"/monthly/', self.raw)
        self.assertNotIn("pmtiles:///", self.raw)


if __name__ == "__main__":
    unittest.main()
