# Sudan Network Map — Service Pulse (GitHub Pages)

Standalone copy of the monthly dashboard's **Network Map**: full-screen
MapLibre map of Sudan with agent pins (clustered, searchable, filterable),
colored POI overlays (shops, pharmacies, schools, banks…), candidate-shop
finder, and per-state hover summaries.

Basemap tiles come from the [OpenFreeMap](https://openfreemap.org) public
instance (Bright style, vector tiles z0–14 — full street-level detail).
POI tiles (`data/poi.pmtiles`, HOT/HDX) and Sudan state boundaries are
bundled in this repo. Total size ≈ 6 MB.

## Run locally

PMTiles needs HTTP **Range** requests, which Python's `http.server` does
not support. Use the bundled dev server:

```bash
python tools/range_server.py 8765 .
# open http://127.0.0.1:8765/
```

(To simulate the GitHub Pages subpath, serve the parent folder and open
`http://127.0.0.1:8765/<folder-name>/`.)

## Deploy to GitHub Pages

1. Push this folder to a GitHub repository (repo root = this folder).
2. Repo **Settings → Pages → Build and deployment → Deploy from a branch**:
   branch `main`, folder `/ (root)`.
3. The site is served at `https://<user>.github.io/<repo>/`. All paths in
   the site are relative, so project subpaths work.

## Built-in data and "Load CSV"

The map opens with built-in sample data (`data/agents.json`, 50 agents)
generated from sample CSVs. Use **Load CSV** (top-left) to replace it in
the browser with your own files — select `agent network directory.csv`
(required) and optionally `Transactions.csv` for tx counts/values. Files
are read locally in the browser and never uploaded anywhere.

> **Privacy:** GitHub Pages is public. Never commit a real agent directory
> CSV (it contains owner names and phone numbers) or generated JSON made
> from one. Keep real data to the Load CSV button only.

## Refresh built-in data / style

Local prep scripts (outputs are committed; nothing runs at deploy time):

```bash
# regenerate data/agents.json from CSVs (strips personal columns,
# canonicalizes Arabic/English state names, aggregates transactions)
python tools/prepare_data.py \
  --directory "agent network directory.csv" \
  --transactions "Transactions.csv" \
  --geojson data/sudan-states.geojson \
  --out data/agents.json

# regenerate the sliced CSS from the dashboard styles.css
python tools/extract_css.py

# regenerate data/style.json from the vendored Bright style
python tools/build_style.py
```

Tests:

```bash
python -m unittest discover -s tests -v
node tests/main.test.js
```

## Fallbacks

- **Basemap outage (OpenFreeMap down):** point `sources.openmaptiles.url`
  in `data/style.json` to a self-hosted planet PMTiles
  (`pmtiles://https://…/planet.pmtiles`) or a GitHub Release asset URL —
  no code changes needed. Attribution text lives in `js/maplibre-workspace.js`.
- **POI file:** if `data/poi.pmtiles` ever needs replacing, the HDX S3 URL
  `pmtiles://https://production-raw-data-api.s3.amazonaws.com/ISO3/SDN/points_of_interest/hotosm_sdn_points_of_interest_osm.pmtiles`
  can be used in `data/style.json` (`sources.hdx-poi.url`) instead.

## Attribution

© OpenStreetMap contributors (ODbL) · OpenFreeMap/OpenMapTiles ·
HOT/HDX POI (ODbL) · geoBoundaries (CC BY 4.0). Agent pins are sample
data, not surveyed locations.
