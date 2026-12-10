import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
BUFF = pathlib.Path(r"C:\Users\wdezzo\Desktop\dashboard report\Report\full_dashboard - buff")

# Classes the workspace markup/JS uses (from BUFF index.html #mapWorkspace
# block and maplibre-workspace.js generated HTML / classList toggles).
REQUIRED_CSS_CLASSES = [
    "ws-hover-tip", "ws-top-left", "ws-icon-btn", "ws-search-field",
    "ws-search-open", "ws-search-result", "ws-search-result-name",
    "ws-search-result-meta", "ws-search-empty", "is-active",
    "ws-filter-panel", "ws-filter-group", "ws-filter-group-title",
    "ws-filter-select-label", "ws-filter-actions", "ws-top-right",
    "ws-bottom-right", "ws-zoom-level", "ws-text-btn", "ws-bottom-left",
    "ws-legend", "ws-legend-title", "ws-legend-item", "ws-legend-status",
    "ws-legend-sep", "ws-legend-hint", "ws-attribution", "ws-info-card",
    "ws-info-head", "ws-info-close", "ws-info-grid", "ws-badge",
    "ws-badge-synthetic", "ws-badge-live", "ws-notice", "section-kicker",
    "button", "button-primary", "button-quiet",
]

REQUIRED_HTML_IDS = [
    "mapWorkspace", "mapWorkspaceCanvas", "wsHoverTip", "wsSearchBtn",
    "wsSearchInput", "wsSearchResults", "wsFilterBtn", "wsFilterPanel",
    "wsFilterDealer", "wsCandidatesToggle", "wsCandidatesRadius",
    "wsFilterAll", "wsFilterNone", "wsClose", "wsZoomLevel", "wsZoomIn",
    "wsZoomOut", "wsReset", "wsLegend", "wsAttribution", "wsInfoCard",
    "wsNotice", "wsLoadCsv", "csvInput",
]


class TestShell(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = (ROOT / "index.html").read_text(encoding="utf-8")
        cls.css = (ROOT / "css" / "style.css").read_text(encoding="utf-8")
        cls.workspace_js = (BUFF / "assets" / "monthly" / "js" / "maplibre-workspace.js").read_text(encoding="utf-8")

    def test_all_referenced_ids_present(self):
        html_ids = set(re.findall(r'id="([^"]+)"', self.html))
        for element_id in REQUIRED_HTML_IDS:
            self.assertIn(element_id, html_ids)
        js_ids = set(re.findall(r"\$\('([A-Za-z0-9_-]+)'\)", self.workspace_js))
        generated_ids = set(re.findall(r'id="([A-Za-z0-9_-]+)"', self.workspace_js))
        dynamic_prefixes = ("ws-search-opt-",)
        for element_id in js_ids:
            ok = element_id in html_ids or element_id in generated_ids or any(
                element_id.startswith(p) for p in dynamic_prefixes)
            self.assertTrue(ok, f"JS references #{element_id} but it is nowhere in HTML/JS")

    def test_css_covers_workspace_classes(self):
        for token in REQUIRED_CSS_CLASSES:
            self.assertIn("." + token, self.css, token)

    def test_no_dashboard_markup(self):
        for forbidden in ("report-tab", "overviewReport", "echarts", "xlsx", "sidebar"):
            self.assertNotIn(forbidden, self.html)

    def test_head_links_and_scripts(self):
        self.assertIn('href="css/style.css"', self.html)
        self.assertIn('href="css/maplibre-gl.css"', self.html)
        positions = []
        for src in ("js/maplibre-gl.js", "js/pmtiles.js", "js/agent-rules.js",
                    "js/location-rules.js", "js/map-rules.js",
                    "js/maplibre-workspace.js", "js/main.js"):
            self.assertIn(f'src="{src}"', self.html)
            positions.append(self.html.index(f'src="{src}"'))
        self.assertEqual(positions, sorted(positions), "script order changed")
        for src in ("js/maplibre-gl.js", "js/pmtiles.js", "js/agent-rules.js",
                    "js/location-rules.js", "js/map-rules.js"):
            self.assertTrue((ROOT / src).is_file(), src)


if __name__ == "__main__":
    unittest.main()
