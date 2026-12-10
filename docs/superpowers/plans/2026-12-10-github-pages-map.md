# GitHub Pages Sudan Network Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish a standalone GitHub Pages site containing only the Sudan Network Map workspace from `full_dashboard - buff`, using OpenFreeMap's Bright basemap API instead of the local 321 MB PMTiles basemap, with the sample CSV data built in and a browser-side CSV loader.

**Architecture:** Copy the existing MapLibre workspace JS/CSS/HTML slice into a flat repo (`index.html`, `css/`, `js/`, `data/`); swap the basemap source to OpenFreeMap Bright (style copy with its POI layers removed, our HDX POI + Sudan-state layers added); generate `data/agents.json` from the sample CSVs with a local Python prep script; a small new `js/main.js` glue (data fetch, CSV parser, Arabic state canonicalization, metrics) replaces the dashboard's 332 KB `app.js` for this page. No bundler, no deploy-time build.

**Tech Stack:** Vanilla JS (MapLibre GL JS 5.5.0 vendor copy, PMTiles JS vendor copy), Python 3 stdlib prep scripts, Python `unittest`, Node tests for pure JS helpers, GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-12-10-github-pages-map-design.md`

## Global Constraints

- Repo is the published site root; total size target ≈ 6 MB; **no file over 100 MB** (largest is `data/poi.pmtiles`, 4.1 MB).
- **No personal data committed:** prep output must not contain Owner Full Name, Phone/WhatsApp, Shop GPS Location (Raw), GPS Altitude/Precision, Detailed Shop Address, or wallet balances. Real CSVs are only ever read in the browser via Load CSV.
- **Relative URLs only** (`data/style.json`, `pmtiles://data/poi.pmtiles`, `js/...`): no root-absolute `/…` paths anywhere in shipped JS/CSS/JSON, so the site works under `username.github.io/<repo>/`.
- Street-level detail preserved: basemap vector tiles z0–14 via `https://tiles.openfreemap.org/planet` (client overzooms to 18), buildings from z13, house numbers at z14.
- Bright's built-in POI symbol layers (`poi_r1`, `poi_r7`, `poi_r20`, `poi_transit`) must be absent from shipped `data/style.json`; POIs come from our `hdx-poi-essential` / `hdx-poi-shops` layers on local `data/poi.pmtiles`.
- Canonical state names are geoBoundaries `shapeName` values from `data/sudan-states.geojson`; Arabic CSV states canonicalize through the alias table in the spec (strip "ولاية"/"الولاية" prefix, then map).
- Vendor files (`js/maplibre-gl.js`, `js/pmtiles.js`, `js/mapbox-gl-rtl-text.js`, `css/maplibre-gl.css`) and copied rule files (`js/agent-rules.js`, `js/location-rules.js`, `js/map-rules.js`) are byte-identical copies from `full_dashboard - buff/assets/monthly/…`. Only `js/maplibre-workspace.js` may differ, and only in the three path constants noted in Task 5.
- Attribution (in workspace caption/control): OpenStreetMap contributors (ODbL), OpenFreeMap/OpenMapTiles, HOT/HDX POI (ODbL), geoBoundaries (CC BY 4.0).
- Source of truth for copied material: `C:\Users\wdezzo\Desktop\dashboard report\Report\full_dashboard - buff` (abbreviated BUFF below). That tree is read-only for this plan.

## Review Focus

- **Arabic state not in the alias table** (new spelling, e.g. missing "الولاية" prefix or a future state rename): canonicalization must fall back to the raw string — pins still render and search still works; only state-hover metrics stay empty. Covered by Task 6 tests.
- **CSV rows with blank/invalid Latitude or Longitude** (or 0,0): `normalizeAgent` yields NaN via `nullableNumber`; the workspace drops such pins (`finiteCoord`). The loader must not crash and must report the dropped count. Covered by Task 6 tests.
- **Transactions.csv whose shortcodes don't overlap the directory:** daily rows for unknown codes are filtered out; agents show zero tx (amber "no tx" ring) instead of errors. Covered by Task 6 tests.
- **OpenFreeMap unreachable or slow:** the whole basemap fails to load. Mitigation is config-only (single source URL in `data/style.json`); the page must show the workspace shell with a visible notice rather than a blank hang. Manual check in Task 7; URL-swap documented in README.
- **Relative `pmtiles://data/poi.pmtiles` URL resolving wrong under a Pages subpath:** pinned by the Task 1 spike before any later task depends on it.

---

### Task 1: Scaffold, vendor copies, and the relative-PMTiles spike

**Files:**
- Create: `index.html`, `css/maplibre-gl.css`, `js/maplibre-gl.js`, `js/pmtiles.js`, `js/mapbox-gl-rtl-text.js`, `js/agent-rules.js`, `js/location-rules.js`, `js/map-rules.js`
- Create: `tools/range_server.py` (dev-only local test server, not part of the published page logic)
- Test: `tests/test_scaffold.py`

**Interfaces:**
- Consumes: BUFF `assets/monthly/libs/{maplibre-gl.js,maplibre-gl.css,pmtiles.js,mapbox-gl-rtl-text.js}`, BUFF `assets/monthly/js/{agent-rules.js,location-rules.js,map-rules.js}`
- Produces: repo skeleton; a pinned decision on the POI source URL form (relative `pmtiles://data/poi.pmtiles` or HDX S3 fallback `pmtiles://https://production-raw-data-api.s3.amazonaws.com/ISO3/SDN/points_of_interest/hotosm_sdn_points_of_interest_osm.pmtiles`), recorded in the plan's Spike Notes section below and consumed by Task 3.
- Produces: `tools/range_server.py` — `python tools/range_server.py [port] [root]`: stdlib `ThreadingHTTPServer` serving `root` (default repo root) with single-range `Range: bytes=` support for `.pmtiles` (206 + `Accept-Ranges`), modeled on BUFF `launcher.py:139-187`. Used by Tasks 6–7 for local verification under a subpath (`/repo/` prefix mount is simulated by serving the parent directory).

- [ ] **Step 1: Initialize repo and copy vendor/rule files byte-identical**

```bash
git init   # only if `git status` says not a repository
cp BUFF/assets/monthly/libs/maplibre-gl.js js/
cp BUFF/assets/monthly/libs/maplibre-gl.css css/
cp BUFF/assets/monthly/libs/pmtiles.js js/
cp BUFF/assets/monthly/libs/mapbox-gl-rtl-text.js js/
cp BUFF/assets/monthly/js/agent-rules.js js/
cp BUFF/assets/monthly/js/location-rules.js js/
cp BUFF/assets/monthly/js/map-rules.js js/
cp BUFF/data/maps/poi.pmtiles data/
cp BUFF/data/maps/sudan-states.geojson data/
cp BUFF/data/maps/sudan.geojson data/
```

- [ ] **Step 2: Write the failing scaffold test**

`tests/test_scaffold.py` (unittest): asserts the 10 copied files exist, each vendor file is byte-identical to its BUFF source (hash compare), and total repo size excluding `.git`/`docs`/`tests`/`tools` is < 20 MB.

- [ ] **Step 3: Run test, verify it fails before copies exist** (run before Step 1 in TDD order if executing strictly; otherwise verify PASS after Step 1)

Run: `python -m unittest tests.test_scaffold -v`
Expected: PASS after copies.

- [ ] **Step 4: Spike — relative PMTiles URL under a subpath**

Create a throwaway `spike.html` (deleted after): loads `js/maplibre-gl.js` + `js/pmtiles.js`, registers the pmtiles protocol, creates a map whose style is inline JSON with one source `{"type":"vector","url":"pmtiles://data/poi.pmtiles"}` and one circle layer on source-layer `points_of_interest`. Serve the **parent** of the repo root with `tools/range_server.py` so the page URL is `http://127.0.0.1:8765/<repo-dir-name>/spike.html` (simulating a Pages project subpath). Open in a browser at Khartoum zoom 14.

- [ ] **Step 5: Record spike outcome and pin the URL form**

In this plan file, append under a `## Spike Notes` heading: which URL form rendered POI dots (relative `pmtiles://data/poi.pmtiles` preferred; HDX S3 URL above is the fallback). Delete `spike.html`. If neither form works, stop and escalate — do not proceed to Task 3.

- [ ] **Step 6: Commit**

```bash
git add index.html css js data tools tests/test_scaffold.py
git commit -m "feat: scaffold site, vendor copies, range server, PMTiles spike"
```

### Task 2: Data prep — sample CSVs to `data/agents.json`

**Files:**
- Create: `tools/prepare_data.py`
- Create: `data/agents.json` (generated)
- Test: `tests/test_prepare_data.py`

**Interfaces:**
- Consumes: BUFF `data/csv/monthly/agent network directory.csv` (50 rows) and BUFF `data/csv/monthly/Transactions.csv` (19,019 rows); `data/sudan-states.geojson` shapeNames.
- Produces: `python tools/prepare_data.py --directory <csv> --transactions <csv> --geojson data/sudan-states.geojson --out data/agents.json` → `{"agents": [...], "daily": [...]}` matching the spec's data contract exactly: agent fields `code, name, entityType, parentDealer, parentFranchise, networkStatus, state (canonical), locality, latitude, longitude, txnWallet{id:"",status:"",balance:0}`; daily one row per agent `{agentCode, date (max event_dt), count, value}` summed from Transactions rows (skip rows with empty shortcode/date; `Charge Amount` ignored — the workspace does not use commission).
- Produces: `canonical_state(raw: str, shape_names: set[str]) -> str` in `tools/prepare_data.py`, implementing spec alias rules (Arabic prefix strip + table; English aliases remapped to shapeNames; identity on exact shapeName match; raw passthrough otherwise). Task 6's JS `canonicalState` must produce identical results — same test vectors.

- [ ] **Step 1: Write failing tests**

`tests/test_prepare_data.py`:
- `test_sample_csv_generates_50_agents`: run prep on the two BUFF CSVs into a temp file; assert 50 agents, 50 daily rows, every agent code from the directory present in daily.
- `test_no_personal_fields`: output text contains none of: any directory row's Owner Full Name or Phone value, `2499` phone prefixes, header names `Owner Full Name`, `Phone`, `GPS Altitude`, `GPS Precision`, `Detailed Shop Address`, `Shop GPS Location`.
- `test_arabic_states_canonicalized`: every agent's `state` is in the geojson shapeName set; specifically the rows whose CSV state (unicode-escaped) is ولاية الخرطوم have `state == "Khartoum"`, and ولاية الجزيرة → `"Gezira"`.
- `test_coordinates_sane`: all lat/lng finite, within Sudan bounds (lat 8–23, lng 21–40), none (0,0).
- `test_daily_aggregation`: for one chosen shortcode, count/value equal an independent csv-module sum over Transactions.csv; date equals max `event_dt` for that code.

- [ ] **Step 2: Run tests, verify failure**

Run: `python -m unittest tests.test_prepare_data -v`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement `tools/prepare_data.py`**

One stdlib-only script: `csv.DictReader(encoding="utf-8-sig")`; field picking mirrors `agent-rules.js` (`agentCode`: code/Agent Code/shortcode; `agentName`: name/Agent / Office Name; state/locality/lat/lng/networkStatus/entityType equivalents) — implement directly in Python, do not port all of `normalizeAgent`. Strip-list columns are simply never read. Alias table = the spec's Arabic table + English remaps. Output `json.dumps(..., ensure_ascii=False)`.

- [ ] **Step 4: Generate and verify**

```bash
python tools/prepare_data.py --directory BUFF/data/csv/monthly/"agent network directory.csv" --transactions BUFF/data/csv/monthly/Transactions.csv --geojson data/sudan-states.geojson --out data/agents.json
python -m unittest tests.test_prepare_data -v
```
Expected: PASS; `data/agents.json` < 200 KB.

- [ ] **Step 5: Commit**

```bash
git add tools/prepare_data.py data/agents.json tests/test_prepare_data.py
git commit -m "feat: generate built-in agents.json from sample CSVs (stripped, canonical states)"
```

### Task 3: Style generation — Bright basemap + our overlays

**Files:**
- Create: `tools/bright-style.src.json` (vendored download of `https://tiles.openfreemap.org/styles/bright`, fetched with a browser UA header — plain urllib gets 403)
- Create: `tools/build_style.py`
- Create: `data/style.json` (generated)
- Test: `tests/test_build_style.py`

**Interfaces:**
- Consumes: `tools/bright-style.src.json`; overlay layer definitions copied from BUFF `scripts/build-map-style.mjs:122-157` (POI) and `:170-198` (state boundaries); POI source URL form pinned in Task 1.
- Produces: `data/style.json` = Bright style with: layers `poi_r1`, `poi_r7`, `poi_r20`, `poi_transit` removed; sources added — `hdx-poi: {type:"vector", url:<Task 1 pinned URL>}`, `sudan-states: {type:"geojson", data:"data/sudan-states.geojson"}`; layers added before the first `label-` layer — `hdx-poi-essential`, `hdx-poi-shops` (verbatim from BUFF generator), `boundary-state-fill`, `boundary-state:outline`, `boundary-state` (verbatim), and new `label-boundary-state` = `{type:"symbol", source:"sudan-states", layout:{text-font:["Noto Sans Regular"], text-field:["get","shapeName"], text-size:["interpolate",["linear"],["zoom"],3,8,5,11,8,14], "text-transform":"uppercase"}, paint:{text-color:"#3a3e62", text-halo-color:"#ffffff", text-halo-width:2}, minzoom:3, maxzoom:10}`.
- Produces: build command `python tools/build_style.py` (offline; reads only `tools/bright-style.src.json`).

- [ ] **Step 1: Write failing tests**

`tests/test_build_style.py` against generated `data/style.json`:
- no layer id in {poi_r1, poi_r7, poi_r20, poi_transit};
- `sources.openmaptiles.url == "https://tiles.openfreemap.org/planet"` and `glyphs` starts with `https://tiles.openfreemap.org/fonts/`;
- `hdx-poi` source url equals the Task 1 pinned form; layers `hdx-poi-essential`/`hdx-poi-shops` exist with source-layer `points_of_interest`;
- `boundary-state` layer and `label-boundary-state` layer exist; the latter's source is `sudan-states` and text-field references `shapeName`;
- every layer id the workspace queries exists: `hdx-poi-essential`, `hdx-poi-shops`, `label-boundary-state` (per `maplibre-workspace.js:699`);
- no root-absolute URLs in the file (no `"/data/`, `"/monthly/` substrings except inside `https://`).

- [ ] **Step 2: Run, verify failure** — `python -m unittest tests.test_build_style -v` → FAIL.

- [ ] **Step 3: Implement `tools/build_style.py`**

Fetch-or-vendored input (script accepts `--src` default `tools/bright-style.src.json`); deepcopy JSON; delete the 4 POI layers; add sources; splice overlay layers before first layer whose id starts with `label-` (same rule as BUFF generator `:160`); write `data/style.json` with 2-space indent. Keep Bright's `sprite`/`glyphs` untouched.

- [ ] **Step 4: Run tests, verify pass** — `python tools/build_style.py && python -m unittest tests.test_build_style -v` → PASS; `data/style.json` expected 55–80 KB.

- [ ] **Step 5: Commit**

```bash
git add tools/bright-style.src.json tools/build_style.py data/style.json tests/test_build_style.py
git commit -m "feat: Bright basemap style with HDX POI and Sudan state layers"
```

### Task 4: HTML shell and CSS slice

**Files:**
- Create: `index.html`
- Create: `css/style.css`
- Test: `tests/test_shell.py`

**Interfaces:**
- Consumes: BUFF `assets/monthly/index.html:1105-1188` (`#mapWorkspace` markup) and BUFF `assets/monthly/css/styles.css` (107 KB) + `css/harmonize.css` (check whether any `.ws-*` rule lives there; include its needed rules too).
- Produces: `index.html` — `<!doctype html>`, head linking `css/style.css` then `css/maplibre-gl.css`, scripts in this exact order with `defer`: `js/maplibre-gl.js`, `js/pmtiles.js`, `js/agent-rules.js`, `js/location-rules.js`, `js/map-rules.js`, `js/maplibre-workspace.js`, `js/main.js`; body = the `#mapWorkspace` div verbatim (ids unchanged) plus one added button `#wsLoadCsv` ("Load CSV") inside `.ws-top-left` next to `#wsFilterBtn`, and `<input id="csvInput" type="file" accept=".csv" multiple hidden>`. No sidebar, no other tabs. `html,body{height:100%}` and `#mapWorkspace{position:fixed;inset:0}` come from the CSS slice.
- Produces: `css/style.css` — theme variables (`:root` custom properties actually referenced by the sliced rules) + every rule whose selector matches an element/class/id used by the workspace markup or generated by `maplibre-workspace.js` (`.ws-*`, `#mapWorkspace*`, `.button` used by filter actions/info card, hover tip, legend, info card).

- [ ] **Step 1: Write failing test**

`tests/test_shell.py`:
- `test_all_referenced_ids_present`: extract every `$('…')` id and `getElementById` literal from `js/maplibre-workspace.js` (copied in Task 5 — if run before Task 5, read the BUFF source path) plus ids hardcoded in Step 2 list; assert each exists in `index.html`.
- `test_css_covers_workspace_classes`: for a fixed list of class tokens the workspace toggles/creates (`ws-search-open`, `ws-search-result`, `ws-legend-item`, `ws-info-card`, `ws-hover-tip`, `ws-filter-panel`, `ws-notice`, `ws-zoom-level`,… — derive by grepping `className`/`classList` in the workspace source), assert `.token` appears in `css/style.css`.
- `test_no_dashboard_markup`: `index.html` contains no `report-tab`, no `overviewReport`, no `echarts`, no `xlsx`.

- [ ] **Step 2: Run, verify failure** — `python -m unittest tests.test_shell -v` → FAIL.

- [ ] **Step 3: Build `index.html`**

Copy `index.html:1105-1188` from BUFF monthly index into the shell above; add the Load CSV button + hidden input; keep the attribution div (`#wsAttribution`, filled by JS). Title: "Sudan Network Map — Service Pulse".

- [ ] **Step 4: Slice `css/style.css`**

Write a throwaway extraction approach inside the task: start from BUFF `styles.css`, keep rules whose selector mentions `#mapWorkspace`, `.ws-`, `.map-caption`, or the specific component classes from the test list, plus `:root` variables they reference; append `html,body{height:100%;margin:0}` and `#mapWorkspace{position:fixed;inset:0;height:100dvh}`. Iterate with the test until coverage passes; then eyeball in the Task 7 browser check.

- [ ] **Step 5: Run tests, verify pass; commit**

```bash
python -m unittest tests.test_shell -v
git add index.html css/style.css tests/test_shell.py
git commit -m "feat: full-screen map shell HTML and sliced workspace CSS"
```

### Task 5: Copy workspace JS with relative-path fixes

**Files:**
- Create: `js/maplibre-workspace.js` (modified copy)
- Test: `tests/test_workspace_paths.py`

**Interfaces:**
- Consumes: BUFF `assets/monthly/js/maplibre-workspace.js` (925 lines).
- Produces: identical file except exactly three changes: (1) `styleSpec = '/monthly/map/style.json'` → `'data/style.json'`; (2) RTL plugin `'/monthly/libs/mapbox-gl-rtl-text.js'` → `'js/mapbox-gl-rtl-text.js'`; (3) `fetch('/data/maps/sudan.geojson')` → `fetch('data/sudan.geojson')`. Attribution constant (line 15) updated to: `© OpenStreetMap contributors (ODbL) · OpenFreeMap/OpenMapTiles · HOT/HDX POI (ODbL) · geoBoundaries (CC BY 4.0)`.

- [ ] **Step 1: Write failing test**

`tests/test_workspace_paths.py`: assert shipped file equals BUFF source after applying the three replacements + attribution line (normalized line-ending compare); assert substrings `/monthly/`, `/data/maps` absent.

- [ ] **Step 2: Run, verify failure** — FAIL (file missing).

- [ ] **Step 3: Copy and patch**

```bash
cp BUFF/assets/monthly/js/maplibre-workspace.js js/
```
Apply the three edits + attribution via editor; `diff` against BUFF must show only those hunks.

- [ ] **Step 4: Run test, verify pass; commit**

```bash
python -m unittest tests.test_workspace_paths -v
git add js/maplibre-workspace.js tests/test_workspace_paths.py
git commit -m "feat: copy MapLibre workspace with relative paths for Pages subpath"
```

### Task 6: Glue `js/main.js` — data pipeline, CSV loader, Arabic state fix

**Files:**
- Create: `js/main.js`
- Test: `tests/main.test.js` (Node, no framework: plain `assert`, run with `node tests/main.test.js`)

**Interfaces:**
- Consumes: `window.AgentRules` (`normalizeAgent`, `channelOf`), `window.MapLibreWorkspace.open/update({agents, byCode, metrics, lookup, daily, onClose})`, `data/agents.json`, `data/sudan-states.geojson`. On `window.load`: fetch both JSONs → `buildLocator(geojson)` → canonicalize → `computeMetrics` → `open`.
- Produces (exported as `window.MainGlue` and via `module.exports` when present, UMD-style like `map-rules.js`):
  - `parseCsv(text) -> Array<Object>` — RFC4180-ish parser: quoted fields, embedded commas/newlines, doubled quotes, `\r\n`, BOM strip; header row → object keys verbatim.
  - `canonicalState(raw, lookup) -> string` — Arabic prefix strip + spec table, English alias remap, identity for exact shapeName, raw passthrough otherwise. Identical vectors to Task 2's `canonical_state`.
  - `buildLookup(features) -> Object` — `lookup[normalizedKey]` → shapeName for every feature (normalized = lowercase, strip non-[a-z0-9] — same rule as `mapNameKey`, `app.js:3701`), plus alias entries from the spec tables.
  - `computeMetrics(agents, daily, lookup) -> {agents, byCode: Map, metrics: Map, lookup, daily}` — subset of `app.js:3753`: filter daily to known codes; per-state `entities/activeAgents/inactiveAgents/dealers/dealerPos/independentPos/merchants/franchises/txnCount/txnValue/transactingOutlets`; register all 19 geojson states with zeroed entries; canonicalize `agent.state` in place before counting (`agent.state = canonicalState(agent.state, lookup)`).
  - `aggregateTransactions(rows) -> daily[]` — port of `app.js:4488-4500` using `field()`-style alias picking (`shortcode|Agent Code`, `event_dt|date`, `Transactions Count`, `Transactions Amount`, `Charge Amount`→commission kept for parity), one `{date, agentCode, count, value, commission}` per code+date.
  - `agentsFromRows(rows, lookup) -> {agents, dropped}` — `AgentRules.normalizeAgent` per row, drop+count rows with non-finite lat/lng.
  - `loadCsvFiles(files) -> Promise<{agents, daily, dropped, sourceName}>` — classify each file by filename containing `transactions` (case-insensitive) vs directory (default); parse; aggregate; return for `MapLibreWorkspace.update`.
- UI wiring: `#wsLoadCsv` click → `#csvInput.click()`; `change` → `loadCsvFiles` → `computeMetrics` → `update` → show `#wsNotice` summary ("Loaded N agents (M dropped: missing coordinates)") for 6 s. `onClose` = `window.scrollTo(0,0)` no-op (page is the map).
- Fallbacks: `data/agents.json` fetch failure → empty agents + notice "Built-in data unavailable — use Load CSV"; geojson fetch failure → lookup from aliases only.

- [ ] **Step 1: Write failing Node tests** (`tests/main.test.js`, loading `js/main.js` in a vm/global-stub harness or via the UMD export)

Cases: quoted-comma CSV field (`"a,b",c`), Arabic comma inside quotes preserved, BOM+`\r\n`; `canonicalState('ولاية الخرطوم')==='Khartoum'`, `canonicalState('الولاية الشمالية')==='Northern'`, `canonicalState('AlJazirah')==='Gezira'`, `canonicalState('Unknown State')==='Unknown State'`, `canonicalState('Khartoum')==='Khartoum'`; `computeMetrics` on a 3-agent fixture (one Arabic-state, one English-alias, one unknown) → metrics under Khartoum/Gezira keys, unknown counted nowhere but present in `byCode`; `aggregateTransactions` sums duplicate code+date rows and skips blank code/date; `agentsFromRows` drops a row with empty Latitude and reports `dropped===1`.

- [ ] **Step 2: Run, verify failure** — `node tests/main.test.js` → FAIL (module missing).

- [ ] **Step 3: Implement `js/main.js`** per Interfaces above. Keep the DOM/LS/fetch parts thin; pure functions first. Browser init guarded by `typeof window !== 'undefined' && document.getElementById('mapWorkspace')`.

- [ ] **Step 4: Run tests, verify pass** — `node tests/main.test.js` → PASS (exit 0, prints ok count).

- [ ] **Step 5: Commit**

```bash
git add js/main.js tests/main.test.js
git commit -m "feat: main glue — CSV loader, Arabic state canonicalization, metrics"
```

### Task 7: Integration verification, README, deploy checklist

**Files:**
- Create: `README.md`
- Test: manual + `tests/test_site_checksums.py` (final guard)

**Interfaces:**
- Consumes: everything above.
- Produces: verified site; rollout instructions for GitHub Pages **Project site** (Settings → Pages → Deploy from branch → `main` `/ (root)`), plus fallback notes (basemap URL swap, S3 POI URL).

- [ ] **Step 1: Write final guard test**

`tests/test_site_checksums.py`: total published size (excluding `.git`, `docs`, `tests`, `tools`) < 20 MB; no file > 100 MB; no shipped file contains `/monthly/` or `/data/maps` or the strings `Owner Full Name`/`Phone / WhatsApp` (agents.json included); `data/agents.json` parses and has 50 agents.

- [ ] **Step 2: Serve under a subpath and run the browser checklist**

Run: `python tools/range_server.py 8765 ..` (parent dir, so URL includes the repo folder name as subpath). Open `http://127.0.0.1:8765/<repo>/index.html`. Verify each, fixing only within the owning task's files:
  1. Bright basemap tiles load (streets/buildings at z13–14 over Khartoum); no console errors; no request to `/monthly/…`.
  2. Our colored POI dots appear at z14+ (shops blue, essential red); Bright's own shop icons do **not** appear.
  3. Agent pins cluster at low zoom; search "Khartoum" returns agents whose sample state is ولاية الخرطوم; state-label hover over Khartoum shows non-zero active/total and channel counts.
  4. Filter panel toggles POI buckets/channels/dealer/status; candidate-POI toggle marks orange points with nearest-agent distance at z14+ in Khartoum.
  5. Click a pin → info card with tx count/value from built-in daily; zoom +/- and Sudan reset work; Arabic labels render shaped correctly (RTL).
  6. Load CSV with the sample directory + Transactions.csv via the button → pins rebuild, notice shows counts; reload page → built-in data returns.
  7. DevTools Network: `poi.pmtiles` requests carry `Range:` and return `206`.

- [ ] **Step 3: Write `README.md`**

Contents: what this is; local run (`python tools/range_server.py 8765 .` — note plain `http.server` lacks Range and PMTiles POIs will fail); regenerate data/style commands; deploy steps for GitHub Pages project site; data-refresh recipe (replace CSVs → rerun `tools/prepare_data.py` → commit); fallback section (basemap outage → point `data/style.json` `sources.openmaptiles.url` to a self-hosted planet PMTiles; POI outage → S3 URL from Task 1); privacy rule (never commit real CSVs).

- [ ] **Step 4: Run full suite**

```bash
python -m unittest discover -s tests -v
node tests/main.test.js
```
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add README.md tests/test_site_checksums.py
git commit -m "docs: README with local run, data refresh, Pages deploy and fallbacks"
```

## Spike Notes

- Task 1 POI source URL form: **relative `pmtiles://data/poi.pmtiles` — VERIFIED 2026-12-10.** Throwaway page at subpath `/map/spike.html` served by `tools/range_server.py` (parent dir as root): MapLibre rendered thousands of `points_of_interest` dots over Khartoum at z12 (screenshot evidence). Task 3 uses this form; HDX S3 fallback not needed.
- Range server verified separately: `Range: bytes=0-126` on `/map/data/poi.pmtiles` → `206`, `Content-Range: bytes 0-126/4132019`, body starts with `PMTiles` magic.
