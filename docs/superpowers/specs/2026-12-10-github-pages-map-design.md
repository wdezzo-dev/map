# GitHub Pages Sudan Network Map — Design

Date: 2026-12-10
Status: Approved by user ("ok", 2026-12-10)

## Intent

Publish a standalone copy of the monthly dashboard's Network Map section
(`full_dashboard - buff/assets/monthly`, MapLibre workspace) as a GitHub Pages
site, so the map alone can be shared by URL. The map must keep street-level
detail (streets, buildings, house numbers, shop POIs at deep zoom).

## Goals

- Standalone full-screen map page: agent pins, clustering, search, filters
  (POI buckets, channels, dealer hierarchy, status), candidate-POI finder,
  state hover summaries, agent info cards — all current workspace features.
- Basemap served by the OpenFreeMap public tile API (Bright style) instead of
  the local 321 MB PMTiles basemap, which exceeds GitHub's 100 MB/file limit.
- Repo total ≈ 6 MB; largest committed file is `data/poi.pmtiles` (4.1 MB).
- Built-in data is the user's sample `agent network directory.csv` (50 agents)
  plus tx totals aggregated from the matching `Transactions.csv` (19,019 rows,
  same 50 shortcodes).
- "Load CSV" button lets a viewer replace the built-in data in the browser
  (directory CSV required, Transactions CSV optional). Files never leave the
  device.
- The Arabic state-name bug is fixed in the new page: CSV states such as
  "ولاية الخرطوم" canonicalize to the GeoJSON `shapeName` ("Khartoum") so state
  hover metrics and search-by-state work for CSV-loaded data. (Today
  `app.js:3673` handles English aliases only and strips non-Latin letters.)

## Non-goals

- No other dashboard tabs (Overview, Service, Transactions, Agent Network),
  no Excel workbook support, no PowerPoint export, no weekly report.
- No offline tile bundling; the page requires internet (GitHub Pages is
  online anyway). The basemap source URL stays a single config value so the
  site can later switch to self-hosted PMTiles (e.g. a GitHub Release asset)
  without code changes.
- No patch to `full_dashboard - buff` itself (separate optional task).

## Constraints

- GitHub: no file over 100 MB; Pages site recommended ≤ 1 GB. GitHub Pages is
  public — no personal data may be committed. The prep script strips Owner
  Full Name, Phone/WhatsApp, Shop GPS Location (Raw), GPS Altitude/Precision,
  Detailed Shop Address, and wallet balances from published data. (Sample CSV
  is fictitious, but stripping is the standing rule for any real file.)
- Project-site subpath: the site may be served from
  `username.github.io/<repo>/`, so every URL must be relative — no
  root-absolute `/data/...` or `/monthly/...` paths (current code uses those
  in `maplibre-workspace.js:734,741,776` and `map/style.json:7-32`).
- PMTiles requires HTTP Range requests. GitHub Pages serves Range; local
  verification needs a Range-capable static server (Python `http.server`
  does not support Range).
- OpenFreeMap public instance: free, no key, attribution required
  ("[OpenFreeMap] © OpenMapTiles, Data from OpenStreetMap"). No SLA — accepted
  risk, mitigated by the single-URL config described above.
- Attribution must credit: OSM contributors (ODbL), OpenFreeMap/OpenMapTiles,
  HOT/HDX POI data (ODbL), geoBoundaries ADM1 (CC BY 4.0).

## Approach (chosen: Option C — online tile API)

Rejected: (A) splitting the 321 MB basemap into per-region/zoom PMTiles under
100 MB each — seams, duplicated style layers, generation risk;
(B) hosting the exact basemap as a GitHub Release asset or Cloudflare R2 —
keeps pixels identical but keeps a 321 MB artifact to maintain, and the user
chose to explore C first.

Option C composition:

1. **Basemap**: copy of OpenFreeMap's Bright style JSON (48 KB), glyphs and
   sprite URLs left remote (`https://tiles.openfreemap.org/...`), source
   `openmaptiles` → `https://tiles.openfreemap.org/planet` (vector tiles
   z0–14, same max zoom as today's Shortbread basemap; client overzooms to 18).
2. **Bright's own POI layers hidden**: delete `poi_r1`, `poi_r7`, `poi_r20`,
   `poi_transit` from our style copy.
3. **Our POI system kept unchanged**: local `data/poi.pmtiles` (HDX,
   source-layer `points_of_interest`) with the existing `hdx-poi-essential`
   and `hdx-poi-shops` circle layers (definitions in
   `scripts/build-map-style.mjs:122-157`), so POI bucket filters, hover
   tooltips, and the candidate-POI feature (`maplibre-workspace.js:438,512`)
   work with zero JS changes.
4. **Sudan states**: `data/sudan-states.geojson` source with the existing
   boundary layers (`build-map-style.mjs:170-198`), plus a new
   `label-boundary-state` symbol layer sourced from this GeoJSON using
   `shapeName` (today's label layer comes from Shortbread `boundary_labels`,
   which no longer exists). The workspace hover already handles `shapeName`
   (`maplibre-workspace.js:574`).
5. **HDX roads overlay dropped**: Bright draws roads itself; the 54 MB
   `roads.pmtiles` is not shipped (saves 54 MB; revisit only if a specific
   road class is missing in Bright).

## File structure (repo root = published site root)

Separate folders, no bundling — vendor files stay byte-identical for easy
upgrades, and each static file caches independently:

```
index.html                  full-screen shell + #mapWorkspace markup + Load CSV button
css/maplibre-gl.css         vendor copy (69 KB)
css/style.css               .ws-* rules + theme vars sliced from monthly/styles.css
js/maplibre-gl.js           vendor (924 KB)
js/pmtiles.js               vendor (52 KB, for local poi.pmtiles)
js/mapbox-gl-rtl-text.js    vendor (207 KB, Arabic shaping)
js/agent-rules.js           copied unchanged (normalizeAgent, channelOf)
js/location-rules.js        copied unchanged (dependency of agent-rules)
js/map-rules.js             copied unchanged (MapRules)
js/maplibre-workspace.js    copied; only 3 path constants made relative
js/main.js                  new glue (~200 lines): data fetch, CSV parser,
                            Arabic state canonicalization, metrics, CSV load
data/style.json             generated Bright copy (see above)
data/poi.pmtiles            copied from buff data/maps (4.1 MB)
data/sudan-states.geojson   copied (290 KB, 19 features incl. Abyei PCA)
data/sudan.geojson          copied (3 KB, bounds)
data/agents.json            generated: { agents: [...], daily: [...] }
tools/prepare_data.py       local prep: sample CSVs -> data/agents.json
tools/build_style.py        local prep: Bright src -> data/style.json
tools/bright-style.src.json vendored download of the Bright style (offline builds)
tests/                      python unittest + node tests for main.js pure functions
```

Total ≈ 6 MB (vs ≈ 386 MB for today's map bundle: 379 MB tiles + 4.4 MB
style/sprites/glyphs + ~2.5 MB JS/CSS) — a 98% reduction, and no file
approaches GitHub's 100 MB limit.

## Data contracts

`data/agents.json`:

```json
{
  "agents": [{
    "code": "6000567", "name": "Al Baraka Trading",
    "entityType": "POS", "parentDealer": "", "parentFranchise": "",
    "networkStatus": "Active", "state": "Khartoum",
    "locality": "…", "latitude": 15.49, "longitude": 32.58,
    "txnWallet": { "id": "", "status": "", "balance": 0 }
  }],
  "daily": [{ "agentCode": "6000567", "date": "2026-11-16", "count": 12, "value": 34000 }]
}
```

- `state` is the canonical geoBoundaries `shapeName`. Prep script and the
  browser CSV loader both canonicalize via the same alias rules:
  strip leading "ولاية"/"الولاية", map Arabic remainder → shapeName
  (الخرطوم→Khartoum, الجزيرة→Gezira, البحر الأحمر→Red Sea, كسلا→Kassala,
  القضارف→Gedaref, نهر النيل→River Nile, الشمالية→Northern, سنار→Sennar,
  النيل الأبيض→White Nile, النيل الأزرق→Blue Nile, جنوب كردفان→South Kordofan,
  شمال كردفان→North Kordofan, غرب كردفان→West Kordofan, جنوب دارفور→South Darfur,
  شمال دارفور→North Darfur, شرق دارفور→East Darfur, وسط دارفور→Central Darfur,
  غرب دارفور→West Darfur); English aliases from `app.js:3673` remapped to
  shapeNames (AlJazirah→Gezira, AlQadarif→Gedaref, BlueNile→Blue Nile,
  NorthKurdufan→North Kordofan, SouthKurdufan→South Kordofan,
  WestKurdufan→West Kordofan, RedSea→Red Sea, RiverNile→River Nile,
  WhiteNile→White Nile, others identity after spacing).
  Unknown states keep their raw string (pins still render; state metrics
  simply won't attach — same graceful degradation as today).
- `daily` is pre-aggregated to one row per agent (sums + latest date from
  `event_dt`), so the workspace's `buildAgentStats` works unchanged and the
  JSON stays ~30 KB. The browser CSV path aggregates `Transactions.csv`
  rows in-memory with the `app.js:4488` algorithm
  (fields: `shortcode`, `event_dt`, `Transactions Count`,
  `Transactions Amount`, `Charge Amount`).
- Agent channel/status semantics are `AgentRules.channelOf` /
  `normalizeAgent` (`agent-rules.js:113-157`) — reused, not reimplemented.

`js/main.js` responsibilities (replacing the relevant slice of the 332 KB
`app.js`): fetch `data/agents.json` + `data/sudan-states.geojson`; build
`lookup` (normalized-name → shapeName, from GeoJSON features + aliases);
canonicalize agent states; compute per-state metrics (subset of
`mapComputeMetrics`, `app.js:3753`: entities, active/inactive, channel
counts, txnCount/txnValue, transactingOutlets); call
`MapLibreWorkspace.open({ agents, byCode, metrics, lookup, daily, onClose })`
— the same option shape as `mapWorkspaceOptions()` (`app.js:4108`).
CSV load: parse files → `AgentRules.normalizeAgent` per row → same pipeline →
`MapLibreWorkspace.update(...)`. Pure helpers (`parseCsv`,
`canonicalState`, `buildLookup`, `computeMetrics`, `aggregateTransactions`)
are exported for Node tests following the UMD pattern in `map-rules.js`.

## Decisions

- Local `poi.pmtiles` (4 MB) over the remote HDX S3 URL: keeps the "tiles in
  GitHub" goal for the one overlay we own, works if S3 changes, and the file
  is tiny. (S3 URL was verified to send `Access-Control-Allow-Origin: *` +
  `Accept-Ranges: bytes`, so it remains a documented fallback.)
- No bundler, no build step at deploy time; `tools/` prep scripts run locally
  and their outputs are committed.
- Sources are copied from `full_dashboard - buff`; that tree is not modified.

## Left to the builder

- Slicing `css/style.css` out of `styles.css` (selector-accurate extraction,
  verified by a coverage test against the ids/classes the workspace uses).
- Exact relative PMTiles URL form (`pmtiles://data/poi.pmtiles` vs S3
  fallback) — pinned by the Task 1 spike under a subpath.
- Whether the "Shop name labels" toggle (re-enabling Bright POI layers)
  ships in v1 — default: no, YAGNI.
