"""Generate data/style.json from the vendored OpenFreeMap Bright style.

Bright (OpenMapTiles schema) provides the basemap via
https://tiles.openfreemap.org/planet. We remove Bright's own POI symbol
layers, then add our HDX POI overlay (local data/poi.pmtiles) and Sudan
state boundaries/labels (data/sudan-states.geojson), copying the layer
definitions used by the monthly dashboard's scripts/build-map-style.mjs.
Glyphs/sprite stay remote (OpenFreeMap serves them over HTTPS).
"""
import argparse
import copy
import json
import sys
from pathlib import Path

POI_SOURCE_URL = "pmtiles://data/poi.pmtiles"
REMOVE_LAYERS = {"poi_r1", "poi_r7", "poi_r20", "poi_transit"}

POI_LAYERS = [
    {
        "id": "hdx-poi-essential",
        "type": "circle",
        "source": "hdx-poi",
        "source-layer": "points_of_interest",
        "minzoom": 11,
        "layout": {"visibility": "visible"},
        "paint": {
            "circle-radius": 3.5,
            "circle-color": "#d93025",
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 0.8,
        },
        "filter": ["any",
                   ["in", ["get", "amenity"], ["literal", ["hospital", "clinic", "pharmacy", "doctors", "dentist",
                                                           "school", "kindergarten", "college", "university", "police", "fire_station",
                                                           "bank", "atm", "fuel", "place_of_worship", "post_office", "bus_station"]]],
                   ["has", "tourism"]],
    },
    {
        "id": "hdx-poi-shops",
        "type": "circle",
        "source": "hdx-poi",
        "source-layer": "points_of_interest",
        "minzoom": 14,
        "layout": {"visibility": "visible"},
        "paint": {
            "circle-radius": 2.5,
            "circle-color": "#1a73e8",
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 0.6,
        },
        "filter": ["has", "shop"],
    },
]

STATE_LAYERS = [
    {
        "id": "boundary-state-fill",
        "type": "fill",
        "source": "sudan-states",
        "minzoom": 5,
        "paint": {"fill-color": "#d32f2f", "fill-opacity": 0},
        "layout": {},
    },
    {
        "id": "boundary-state:outline",
        "type": "line",
        "source": "sudan-states",
        "minzoom": 5,
        "paint": {"line-color": "rgba(255,255,255,0.85)", "line-width": 3, "line-opacity": 1},
        "layout": {"line-cap": "round", "line-join": "round"},
    },
    {
        "id": "boundary-state",
        "type": "line",
        "source": "sudan-states",
        "minzoom": 5,
        "paint": {"line-color": "#d32f2f", "line-width": 1.8, "line-dasharray": [4, 2, 1, 2], "line-opacity": 1},
        "layout": {"line-join": "round"},
    },
    {
        "id": "label-boundary-state",
        "type": "symbol",
        "source": "sudan-states",
        "minzoom": 3,
        "maxzoom": 10,
        "layout": {
            "text-field": ["get", "shapeName"],
            "text-font": ["Noto Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 3, 8, 5, 11, 8, 14],
            "text-transform": "uppercase",
            "text-anchor": "center",
        },
        "paint": {
            "text-color": "#3a3e62",
            "text-halo-color": "#ffffff",
            "text-halo-width": 2,
            "text-halo-blur": 1,
        },
    },
]


def build(src_style):
    style = copy.deepcopy(src_style)
    style["layers"] = [l for l in style["layers"] if l.get("id") not in REMOVE_LAYERS]
    style["sources"]["hdx-poi"] = {
        "type": "vector",
        "url": POI_SOURCE_URL,
        "attribution": "© OpenStreetMap contributors · ODbL 1.0",
    }
    style["sources"]["sudan-states"] = {
        "type": "geojson",
        "data": "data/sudan-states.geojson",
        "attribution": "geoBoundaries · CC BY 4.0",
    }
    overlays = POI_LAYERS + STATE_LAYERS
    first_symbol = next(
        (i for i, l in enumerate(style["layers"]) if l.get("type") == "symbol"),
        len(style["layers"]),
    )
    style["layers"][first_symbol:first_symbol] = overlays
    return style


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--src", default=str(Path(__file__).with_name("bright-style.src.json")))
    parser.add_argument("--out", default=str(Path(__file__).resolve().parent.parent / "data" / "style.json"))
    args = parser.parse_args(argv)

    src = json.loads(Path(args.src).read_text(encoding="utf-8"))
    style = build(src)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(style, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {out} ({len(style['layers'])} layers)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
