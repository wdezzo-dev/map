/* Full-screen offline MapLibre workspace for the Sudan agent network.
   Vector basemap from local PMTiles, agent pins as a GeoJSON circle layer.
   No remote calls and no workbook rows leave the browser. */
(function () {
  'use strict';

  var maplibregl = window.maplibregl;
  var rules = window.MapRules || {};
  var locationRules = window.LocationRules || {};
  var CHANNEL_COLORS = {
    Dealer: '#55D6C2', 'Dealer POS': '#79B7FF', 'Independent POS': '#B6A0FF',
    Merchant: '#F2BB68', Franchise: '#8ED3A6'
  };
  var NO_DATA_TEXT = 'Detailed offline map data unavailable — showing bundled Sudan overview.';
  var ATTRIBUTION = '© OpenStreetMap contributors (ODbL) · OpenFreeMap/OpenMapTiles · HOT/HDX POI (ODbL) · geoBoundaries (CC BY 4.0)';
  var FALLBACK_BOUNDS = { minLng: 21.8, minLat: 8.7, maxLng: 38.6, maxLat: 23.0 };
  var FILTER_KEY = 'servicePulseMapFiltersV1';
  var POI_BUCKET_COLORS = {
    Shops: '#1a73e8', Pharmacies: '#34a853', Schools: '#fbbc04', Banks: '#7c4dff',
    Restaurants: '#ea4335', Worship: '#9c27b0', Health: '#009688', Transport: '#ff9800', Other: '#9e9e9e'
  };
  var POI_ESSENTIAL_AMENITIES = {
    Pharmacies: ['pharmacy'],
    Schools: ['school', 'kindergarten', 'college', 'university'],
    Banks: ['bank', 'atm'],
    Restaurants: ['restaurant', 'cafe', 'fast_food', 'bar', 'pub'],
    Worship: ['place_of_worship'],
    Health: ['hospital', 'clinic', 'doctors', 'dentist'],
    Transport: ['bus_station', 'fuel', 'parking']
  };
  var filters = { poi: {}, channels: {}, dealer: '', status: { inactive: true, noTx: true, blocked: true }, candidates: { on: false, radius: 1000 } };
  Object.keys(POI_BUCKET_COLORS).forEach(function (b) { filters.poi[b] = true; });
  Object.keys(CHANNEL_COLORS).forEach(function (c) { filters.channels[c] = true; });

  var map = null;
  var options = {};
  var agents = [];
  var byCode = {};
  var metrics = new Map();
  var totalsByCode = new Map();
  var agentStatsByCode = new Map();
  var lookup = {};
  var focusedCode = null;
  var searchMatches = [];
  var activeIndex = -1;
  var wired = false;
  var sudanBounds = null;
  var pmtilesRegistered = false;

  function AVAILABLE() { return Boolean(maplibregl); }

  function finiteCoord(value) {
    if (rules.finiteCoord) return rules.finiteCoord(value);
    if (value === null || value === undefined || value === '') return NaN;
    var parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  function lookupAgent(code) {
    if (rules.agentByCode) return rules.agentByCode(byCode, code);
    var key = String(code || '').trim().toLowerCase();
    return (byCode && byCode[key]) || null;
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function $(id) { return document.getElementById(id); }

  function channelOf(agent) {
    if (window.AgentRules && typeof window.AgentRules.channelOf === 'function') return window.AgentRules.channelOf(agent);
    return String((agent && agent.entityType) || '');
  }
  function buildAgentStats(daily) {
    var out = new Map();
    (Array.isArray(daily) ? daily : []).forEach(function (row) {
      var key = String(row && (row.agentCode || row.code) || '').trim().toLowerCase();
      if (!key) return;
      var entry = out.get(key) || { count: 0, value: 0, lastDate: '' };
      entry.count += Number(row.count) || 0;
      entry.value += Number(row.value) || 0;
      var d = String(row.date || '').slice(0, 10);
      if (d && d > entry.lastDate) entry.lastDate = d;
      out.set(key, entry);
    });
    return out;
  }
  function agentStats(code) {
    var key = String(code || '').trim().toLowerCase();
    return (agentStatsByCode && agentStatsByCode.get(key)) || { count: 0, value: 0, lastDate: '' };
  }
  function totalsFor(code) {
    var s = agentStats(code);
    return { count: s.count, value: s.value };
  }
  function mapNameKey(value) { return String(value == null ? '' : value).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function stateMetricsFor(name) {
    var key = mapNameKey(name);
    var canonical = lookup[key] || lookup[name] || name;
    if (metrics instanceof Map) return metrics.get(canonical) || metrics.get(name) || null;
    return (metrics && (metrics[canonical] || metrics[name])) || null;
  }

  function loadFilters() {
    try {
      var raw = window.localStorage.getItem(FILTER_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.poi) Object.keys(filters.poi).forEach(function (b) { if (parsed.poi[b] !== undefined) filters.poi[b] = !!parsed.poi[b]; });
      if (parsed && parsed.channels) Object.keys(filters.channels).forEach(function (c) { if (parsed.channels[c] !== undefined) filters.channels[c] = !!parsed.channels[c]; });
      if (parsed && typeof parsed.dealer === 'string') filters.dealer = parsed.dealer;
      if (parsed && parsed.status) {
        ['inactive','noTx','blocked'].forEach(function (k) { if (parsed.status[k] !== undefined) filters.status[k] = !!parsed.status[k]; });
      }
      if (parsed && parsed.candidates) {
        if (parsed.candidates.on !== undefined) filters.candidates.on = !!parsed.candidates.on;
        if (Number.isFinite(Number(parsed.candidates.radius))) filters.candidates.radius = Number(parsed.candidates.radius);
      }
    } catch (e) { /* ignore */ }
  }
  function saveFilters() {
    try { window.localStorage.setItem(FILTER_KEY, JSON.stringify(filters)); } catch (e) { /* ignore */ }
  }
  function enabledPoiBuckets() { return Object.keys(filters.poi).filter(function (b) { return filters.poi[b]; }); }
  function enabledChannels() { return Object.keys(filters.channels).filter(function (c) { return filters.channels[c]; }); }
  function poiBucket(props) {
    props = props || {};
    var a = String(props.amenity || '').toLowerCase();
    if (props.shop) return 'Shops';
    if (a === 'pharmacy') return 'Pharmacies';
    for (var b in POI_ESSENTIAL_AMENITIES) {
      if (POI_ESSENTIAL_AMENITIES[b].indexOf(a) !== -1) return b;
    }
    if (props.tourism) return 'Restaurants';
    return 'Other';
  }

  function agentFeature(agent) {
    var lat = finiteCoord(agent && agent.latitude);
    var lng = finiteCoord(agent && agent.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    var stats = agentStats(agent.code);
    return {
      type: 'Feature',
      id: agent.code,
      geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: {
        code: agent.code,
        name: agent.name,
        channel: channelOf(agent),
        parentDealer: String(agent.parentDealer || ''),
        parentFranchise: String(agent.parentFranchise || ''),
        networkStatus: String(agent.networkStatus || ''),
        txnWalletStatus: String(agent.txnWalletStatus || (agent.txnWallet && agent.txnWallet.status) || ''),
        txCount: stats.count,
        txValue: stats.value,
        lastTxDate: stats.lastDate || ''
      }
    };
  }
  function agentsGeoJson() {
    var features = (Array.isArray(agents) ? agents : []).map(agentFeature).filter(Boolean);
    return { type: 'FeatureCollection', features: features };
  }
  function filteredAgentsGeoJson() {
    var list = filteredAgentsForMap();
    return { type: 'FeatureCollection', features: list.map(agentFeature).filter(Boolean) };
  }

  function computeBounds(data) {
    var geometry = data;
    if (data && data.type === 'Feature') geometry = data.geometry;
    else if (data && data.type === 'FeatureCollection' && Array.isArray(data.features) && data.features.length) geometry = data.features[0].geometry;
    if (!geometry || !geometry.coordinates) return null;
    var box = { minLng: Infinity, minLat: Infinity, maxLng: -Infinity, maxLat: -Infinity };
    function visit(coords) {
      if (!Array.isArray(coords)) return;
      if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
        box.minLng = Math.min(box.minLng, coords[0]);
        box.maxLng = Math.max(box.maxLng, coords[0]);
        box.minLat = Math.min(box.minLat, coords[1]);
        box.maxLat = Math.max(box.maxLat, coords[1]);
        return;
      }
      coords.forEach(visit);
    }
    visit(geometry.coordinates);
    return Number.isFinite(box.minLng) ? box : null;
  }

  function ensurePmtiles() {
    if (pmtilesRegistered) return;
    if (window.pmtiles && maplibregl && typeof maplibregl.addProtocol === 'function') {
      try {
        var Protocol = window.pmtiles.Protocol;
        var protocol = (typeof Protocol === 'function') ? new Protocol() : null;
        if (protocol && typeof protocol.tile === 'function') {
          maplibregl.addProtocol('pmtiles', protocol.tile.bind(protocol));
        }
        pmtilesRegistered = true;
      } catch (error) { /* ignore */ }
    }
  }

  function buildCircleColorMatch() {
    var entries = [];
    Object.keys(CHANNEL_COLORS).forEach(function (channel) {
      entries.push(channel);
      entries.push(CHANNEL_COLORS[channel]);
    });
    entries.push('#55D6C2');
    return ['match', ['get', 'channel']].concat(entries);
  }

  function addAgentLayers() {
    if (!map) return;
    var data = filteredAgentsGeoJson();
    var source = map.getSource('agents');
    var clustered = source && source._options && source._options.cluster;
    if (source && !clustered) {
      ['agents-cluster-count','agents-clusters','agents-circle'].forEach(function (id) { try { if (map.getLayer(id)) map.removeLayer(id); } catch (e) {} });
      try { map.removeSource('agents'); } catch (e) {}
      source = null;
    }
    if (!source) {
      map.addSource('agents', { type: 'geojson', data: data, promoteId: 'code', cluster: true, clusterRadius: 40, clusterMaxZoom: 12 });
    } else {
      source.setData(data);
    }
    var strokeExpr = ['case',
      ['==', ['get', 'txnWalletStatus'], 'Blocked'], '#e53935',
      ['==', ['get', 'networkStatus'], 'Inactive'], '#9e9e9e',
      ['<=', ['to-number', ['get', 'txCount'], 0], 0], '#f59e0b',
      '#ffffff'
    ];
    if (!map.getLayer('agents-clusters')) {
      map.addLayer({
        id: 'agents-clusters', type: 'circle', source: 'agents', filter: ['has', 'point_count'],
        paint: {
          'circle-color': ['step', ['get', 'point_count'], '#4aa8ff', 20, '#2f7de1', 50, '#1f5fbf'],
          'circle-radius': ['step', ['get', 'point_count'], 14, 20, 18, 50, 24],
          'circle-stroke-color': '#fff', 'circle-stroke-width': 2
        }
      });
    }
    if (!map.getLayer('agents-cluster-count')) {
      map.addLayer({
        id: 'agents-cluster-count', type: 'symbol', source: 'agents', filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 12 },
        paint: { 'text-color': '#ffffff' }
      });
    }
    if (!map.getLayer('agents-circle')) {
      map.addLayer({
        id: 'agents-circle', type: 'circle', source: 'agents', filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': 6,
          'circle-color': buildCircleColorMatch(),
          'circle-stroke-color': strokeExpr,
          'circle-stroke-width': 1.5
        }
      });
    } else {
      try { map.setPaintProperty('agents-circle', 'circle-stroke-color', strokeExpr); } catch (e) { /* ignore */ }
      try { map.setPaintProperty('agents-circle', 'circle-stroke-width', 1.5); } catch (e) { /* ignore */ }
      try { map.setFilter('agents-circle', ['!', ['has', 'point_count']]); } catch (e) { /* ignore */ }
    }
    if (!map.getSource('agent-focus')) {
      map.addSource('agent-focus', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    }
    if (!map.getLayer('agent-focus-ring')) {
      map.addLayer({
        id: 'agent-focus-ring', type: 'circle', source: 'agent-focus',
        paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#F2BB68', 'circle-stroke-width': 3 }
      });
    }
  }

  function showFocus(agent) {
    if (!map || !map.getSource('agent-focus')) return;
    var lat = finiteCoord(agent && agent.latitude);
    var lng = finiteCoord(agent && agent.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    map.getSource('agent-focus').setData({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: {} }]
    });
  }

  function updateZoomLevel() {
    if (!map) return;
    var badge = $('wsZoomLevel');
    if (badge) badge.textContent = 'Zoom ' + map.getZoom().toFixed(1);
  }

  function renderInfoCard(agent) {
    var panel = $('wsInfoCard');
    if (!panel || !agent) return;
    var totals = totalsFor(agent.code);
    var location = agent.location || {};
    var synthetic = locationRules.isSynthetic && locationRules.isSynthetic(location);
    var gps = locationRules.isGpsFix && locationRules.isGpsFix(location);
    var badge = synthetic
      ? '<span class="ws-badge ws-badge-synthetic">Synthetic / unverified</span>'
      : gps ? '<span class="ws-badge ws-badge-live">Live GPS</span>'
        : '<span class="ws-badge">Registered office</span>';
    var fields = [
      ['Agent code', agent.code], ['Agent name', agent.name],
      ['Entity type', agent.entityType], ['Dealer / parent', agent.parentDealer || agent.parentFranchise || '—'],
      ['State', agent.state], ['Locality', agent.locality],
      ['Network status', agent.networkStatus],
      ['Transaction count', String(totals.count)], ['Transaction value', 'SDG ' + (totals.value || 0)]
    ];
    panel.innerHTML = '<div class="ws-info-head"><div><span class="section-kicker">AGENT LOCATION</span>' +
      '<h3>' + escapeHtml(agent.name || agent.code || 'Agent') + '</h3>' + badge + '</div>' +
      '<button type="button" class="ws-info-close" id="wsInfoClose" aria-label="Close agent card">×</button></div>' +
      '<dl class="ws-info-grid">' + fields.map(function (field) {
        return '<div><dt>' + escapeHtml(field[0]) + '</dt><dd>' + escapeHtml(field[1]) + '</dd></div>';
      }).join('') + '</dl>' +
      '<button type="button" class="button button-primary" id="wsInfoOpen">Open full agent details</button>';
    panel.hidden = false;
    var closeBtn = $('wsInfoClose');
    if (closeBtn) closeBtn.onclick = function () { panel.hidden = true; };
    var openBtn = $('wsInfoOpen');
    if (openBtn) openBtn.onclick = function () { if (typeof options.onOpenAgentDetail === 'function') options.onOpenAgentDetail(agent.code); };
  }

  function renderSearchResults(term) {
    var box = $('wsSearchResults');
    var input = $('wsSearchInput');
    if (!box || !input) return;
    var needle = String(term || '').trim();
    searchMatches = needle && rules.matchesFor ? rules.matchesFor(agents, needle, 10) : [];
    activeIndex = -1;
    input.setAttribute('aria-expanded', searchMatches.length ? 'true' : 'false');
    if (!needle) { box.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = searchMatches.length
      ? searchMatches.map(function (agent, index) {
        return '<button type="button" class="ws-search-result" role="option" id="ws-search-opt-' + index + '" data-index="' + index + '" aria-selected="false">' +
          '<span class="ws-search-result-name">' + escapeHtml(agent.name || agent.code || 'Agent') + '</span>' +
          '<span class="ws-search-result-meta">' + escapeHtml(agent.code || '—') + ' · ' + escapeHtml(agent.state || '—') + '</span></button>';
      }).join('')
      : '<div class="ws-search-empty">No agents match that search.</div>';
    box.hidden = false;
  }

  function chooseSearchResult(index) {
    var agent = searchMatches[index];
    if (!agent) return;
    var box = $('wsSearchResults');
    var input = $('wsSearchInput');
    if (box) { box.hidden = true; box.innerHTML = ''; }
    if (input) { input.value = String(agent.name || agent.code || ''); input.setAttribute('aria-expanded', 'false'); }
    var root = $('mapWorkspace');
    if (root) root.classList.remove('ws-search-open');
    selectAgent(agent, true);
  }

  function buildLegend() {
    var legend = $('wsLegend');
    var attribution = $('wsAttribution');
    if (attribution) attribution.textContent = ATTRIBUTION;
    if (!legend) return;
    var colors = Object.keys(CHANNEL_COLORS).map(function (channel) {
      return '<span class="ws-legend-item"><i style="background:' + CHANNEL_COLORS[channel] + '"></i>' + escapeHtml(channel) + '</span>';
    }).join('');
    legend.innerHTML = '<span class="ws-legend-title">Agent channels</span>' + colors +
      '<span class="ws-legend-hint">Click a pin for details</span>';
  }

  function rebuildDealerFilter() {
    var sel = $('wsFilterDealer');
    if (!sel) return;
    var current = String(filters.dealer || '');
    var dealers = (Array.isArray(agents) ? agents : [])
      .filter(function (a) { return channelOf(a) === 'Dealer'; })
      .map(function (a) { return { code: String(a.code || ''), name: String(a.name || a.code || '') }; })
      .filter(function (d) { return d.code; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
    var html = '<option value="">All dealers</option>';
    dealers.forEach(function (d) {
      html += '<option value="' + escapeHtml(d.code) + '">' + escapeHtml(d.name + ' (' + d.code + ')') + '</option>';
    });
    sel.innerHTML = html;
    if (current && dealers.some(function (d) { return d.code === current; })) sel.value = current;
    else { sel.value = ''; filters.dealer = ''; }
  }

  function haversineM(lat1, lon1, lat2, lon2) {
    var R = 6371000;
    var toRad = function (d) { return d * Math.PI / 180; };
    var dLat = toRad(lat2 - lat1);
    var dLon = toRad(lon2 - lon1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function nearestActiveAgentDistance(lat, lon) {
    var best = Infinity;
    (Array.isArray(agents) ? agents : []).forEach(function (a) {
      if (String(a.networkStatus || '') !== 'Active') return;
      var alat = finiteCoord(a.latitude);
      var alon = finiteCoord(a.longitude);
      if (!Number.isFinite(alat) || !Number.isFinite(alon)) return;
      var d = haversineM(lat, lon, alat, alon);
      if (d < best) best = d;
    });
    return best;
  }
  function ensureCandidateLayer() {
    if (!map) return;
    if (!map.getSource('candidates')) {
      map.addSource('candidates', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    }
    if (!map.getLayer('candidates-circle')) {
      map.addLayer({
        id: 'candidates-circle',
        type: 'circle',
        source: 'candidates',
        paint: {
          'circle-radius': 5,
          'circle-color': '#ff9800',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.5,
          'circle-opacity': 0.9
        }
      });
    }
  }
  function updateCandidates() {
    if (!map) return;
    ensureCandidateLayer();
    var src = map.getSource('candidates');
    if (!src) return;
    if (!filters.candidates.on) { src.setData({ type: 'FeatureCollection', features: [] }); return; }
    var radius = Number(filters.candidates.radius) || 1000;
    var poiLayers = ['hdx-poi-essential', 'hdx-poi-shops'].filter(function (id) { try { return !!map.getLayer(id); } catch (e) { return false; } });
    var feats = [];
    try { feats = map.queryRenderedFeatures({ layers: poiLayers }); } catch (e) { feats = []; }
    var seen = {};
    var out = [];
    for (var i = 0; i < feats.length && out.length < 300; i++) {
      var f = feats[i];
      var g = f.geometry;
      if (!g || g.type !== 'Point' || !g.coordinates) continue;
      var lon = g.coordinates[0], lat = g.coordinates[1];
      var key = lon.toFixed(5) + ',' + lat.toFixed(5);
      if (seen[key]) continue;
      seen[key] = true;
      var d = nearestActiveAgentDistance(lat, lon);
      if (d > radius) {
        var p = f.properties || {};
        out.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name: p.name || '', category: p.amenity || p.shop || p.tourism || 'POI', nearestM: Math.round(d) } });
      }
    }
    src.setData({ type: 'FeatureCollection', features: out });
  }

  function filteredAgentsForMap() {
    var chans = enabledChannels();
    var dealer = String(filters.dealer || '');
    return (Array.isArray(agents) ? agents : []).filter(function (a) {
      if (chans.indexOf(channelOf(a)) === -1) return false;
      if (dealer && String(a.code || '') !== dealer && String(a.parentDealer || '') !== dealer) return false;
      if (!filters.status.inactive && String(a.networkStatus || '') === 'Inactive') return false;
      if (!filters.status.blocked && String((a.txnWallet && a.txnWallet.status) || a.txnWalletStatus || '') === 'Blocked') return false;
      if (!filters.status.noTx && (agentStats(a.code).count || 0) <= 0) return false;
      var lat = finiteCoord(a && a.latitude);
      var lng = finiteCoord(a && a.longitude);
      return Number.isFinite(lat) && Number.isFinite(lng);
    });
  }
  function fitToFilteredAgents() {
    if (!map) return;
    var list = filteredAgentsForMap();
    if (!list.length) return;
    if (list.length === 1) {
      try { map.flyTo({ center: [Number(list[0].longitude), Number(list[0].latitude)], zoom: 12, duration: 800 }); } catch (e) { /* ignore */ }
      return;
    }
    var bounds = new maplibregl.LngLatBounds();
    list.forEach(function (a) { bounds.extend([Number(a.longitude), Number(a.latitude)]); });
    try { map.fitBounds(bounds, { padding: 50, maxZoom: 12, duration: 800 }); } catch (e) { /* ignore */ }
  }

  function applyFilters() {
    if (!map) return;
    var enabledPoi = enabledPoiBuckets();
    var shopsOn = enabledPoi.indexOf('Shops') !== -1;
    // essential layer: base essential filter AND enabled buckets
    var namedAmenities = [];
    if (enabledPoi.indexOf('Pharmacies') !== -1) namedAmenities.push('pharmacy');
    Object.keys(POI_ESSENTIAL_AMENITIES).forEach(function (b) {
      if (enabledPoi.indexOf(b) !== -1) namedAmenities = namedAmenities.concat(POI_ESSENTIAL_AMENITIES[b]);
    });
    var essentialBranches = [];
    if (enabledPoi.indexOf('Pharmacies') !== -1) essentialBranches.push(['==', ['get', 'amenity'], 'pharmacy']);
    if (namedAmenities.length) essentialBranches.push(['in', ['get', 'amenity'], ['literal', namedAmenities]]);
    if (enabledPoi.indexOf('Restaurants') !== -1) essentialBranches.push(['has', 'tourism']);
    if (enabledPoi.indexOf('Other') !== -1) {
      var namedAll = ['pharmacy'].concat(Object.keys(POI_ESSENTIAL_AMENITIES).reduce(function (a, b) { return a.concat(POI_ESSENTIAL_AMENITIES[b]); }, []));
      essentialBranches.push(['all', ['has', 'amenity'], ['!', ['in', ['get', 'amenity'], ['literal', namedAll]]], ['!', ['has', 'tourism']]]);
    }
    var essentialFilter = ['all',
      ['any',
        ['in', ['get', 'amenity'], ['literal', ['hospital','clinic','doctors','dentist','school','kindergarten','college','university','police','fire_station','bank','atm','fuel','place_of_worship','post_office','bus_station']]],
        ['has', 'tourism']],
      essentialBranches.length ? ['any'].concat(essentialBranches) : ['==', ['get', 'amenity'], '__none__']
    ];
    if (!enabledPoi.length) essentialFilter = ['==', ['get', 'amenity'], '__none__'];
    try { if (map.getLayer('hdx-poi-essential')) map.setFilter('hdx-poi-essential', essentialFilter); } catch (e) { /* ignore */ }
    var shopsFilter = shopsOn ? ['has', 'shop'] : ['==', ['get', 'shop'], '__none__'];
    try { if (map.getLayer('hdx-poi-shops')) map.setFilter('hdx-poi-shops', shopsFilter); } catch (e) { /* ignore */ }
    // agents - data-driven filtering so clusters reflect active filters
    try {
      var src = map.getSource('agents');
      if (src && typeof src.setData === 'function') src.setData(filteredAgentsGeoJson());
      if (map.getLayer('agents-circle')) map.setFilter('agents-circle', ['!', ['has', 'point_count']]);
    } catch (e) { /* ignore */ }
    if (filters.candidates.on) updateCandidates();
    buildLegend();
  }

  function buildLegend() {
    var legend = $('wsLegend');
    var attribution = $('wsAttribution');
    if (attribution) attribution.textContent = ATTRIBUTION;
    if (!legend) return;
    var rows = [];
    enabledPoiBuckets().forEach(function (b) {
      rows.push('<span class="ws-legend-item"><i style="background:' + POI_BUCKET_COLORS[b] + '"></i>' + escapeHtml(b) + '</span>');
    });
    enabledChannels().forEach(function (c) {
      rows.push('<span class="ws-legend-item"><i style="background:' + CHANNEL_COLORS[c] + '"></i>' + escapeHtml(c) + '</span>');
    });
    var status = '<span class="ws-legend-sep"></span>' +
      '<span class="ws-legend-item ws-legend-status"><i style="background:#fff;border:2px solid #f59e0b"></i>No tx in period</span>' +
      '<span class="ws-legend-item ws-legend-status"><i style="background:#fff;border:2px solid #9e9e9e"></i>Inactive</span>' +
      '<span class="ws-legend-item ws-legend-status"><i style="background:#fff;border:2px solid #e53935"></i>Blocked wallet</span>';
    var cand = filters.candidates.on ? '<span class="ws-legend-item"><i style="background:#ff9800"></i>Candidate POI</span>' : '';
    legend.innerHTML = '<span class="ws-legend-title">Visible layers</span>' + rows.join('') + status + cand +
      '<span class="ws-legend-hint">Hover a feature for details</span>';
  }

  function fmtCompact(n) {
    var v = Number(n) || 0;
    var abs = Math.abs(v);
    if (abs >= 1000000) return (v / 1000000).toFixed(1) + 'M';
    if (abs >= 1000) return (v / 1000).toFixed(1) + 'K';
    return String(Math.round(v));
  }
  function showHoverTip(feature, lngLat) {
    var tip = $('wsHoverTip');
    if (!tip || !feature) { hideHoverTip(); return; }
    var props = feature.properties || {};
    if (props.point_count) {
      var htmlc = '<strong>' + escapeHtml(String(props.point_count)) + ' agents</strong><span>Click to zoom in</span>';
      tip.innerHTML = htmlc;
      tip.hidden = false;
      if (map && lngLat) { var ptc = map.project(lngLat); tip.style.left = (ptc.x + 12) + 'px'; tip.style.top = (ptc.y + 12) + 'px'; }
      return;
    }
    var agent = props.code ? lookupAgent(props.code) : null;
    var html = '';
    if (agent) {
      var stats = agentStats(agent.code);
      var title = agent.name || agent.code || 'Agent';
      html += '<strong>' + escapeHtml(title) + '</strong>';
      html += '<span>' + escapeHtml(String(agent.code || '')) + ' · ' + escapeHtml(channelOf(agent)) + '</span>';
      html += '<span>Network: ' + escapeHtml(String(agent.networkStatus || '—')) + ' · Txn wallet: ' + escapeHtml(String((agent.txnWallet && agent.txnWallet.status) || agent.txnWalletStatus || '—')) + '</span>';
      html += '<span>Period tx: ' + escapeHtml(String(stats.count)) + ' · Value: SDG ' + escapeHtml(fmtCompact(stats.value)) + (stats.lastDate ? ' · Last: ' + escapeHtml(stats.lastDate) : '') + '</span>';
      if (agent.parentDealer) html += '<span>Parent dealer: ' + escapeHtml(String(agent.parentDealer)) + '</span>';
    } else if (props.shapeName || (feature.layer && feature.layer.id === 'label-boundary-state')) {
      var stateName = props.shapeName || props.name || '';
      var sm = stateMetricsFor(stateName) || {};
      html += '<strong>' + escapeHtml(String(stateName)) + '</strong>';
      html += '<span>Agents: ' + escapeHtml(String(sm.activeAgents || 0)) + ' active / ' + escapeHtml(String(sm.entities || 0)) + ' total · Inactive: ' + escapeHtml(String(sm.inactiveAgents || 0)) + '</span>';
      html += '<span>Channels: ' + escapeHtml(String(sm.dealers || 0)) + ' dealers · ' + escapeHtml(String(sm.dealerPos || 0)) + ' dealer POS · ' + escapeHtml(String(sm.independentPos || 0)) + ' ind. POS · ' + escapeHtml(String(sm.merchants || 0)) + ' merchants</span>';
      html += '<span>Period tx: ' + escapeHtml(String(sm.txnCount || 0)) + ' · Value: SDG ' + escapeHtml(fmtCompact(sm.txnValue || 0)) + ' · Transacting: ' + escapeHtml(String(sm.transactingOutlets || 0)) + '</span>';
    } else if (props.nearestM !== undefined) {
      html += '<strong>' + escapeHtml(String(props.name || 'Candidate POI')) + '</strong>';
      html += '<span>Candidate: ' + escapeHtml(String(props.category || 'POI')) + '</span>';
      html += '<span>Nearest active agent: ' + escapeHtml(String(props.nearestM)) + ' m</span>';
      html += '<span style="color:#f59e0b">No active agent within selected radius</span>';
    } else {
      var title2 = props.name || props.code || 'Feature';
      var sub = '';
      if (props.channel) sub = props.channel;
      else if (props.amenity) sub = String(props.amenity).replace(/_/g, ' ');
      else if (props.shop) sub = 'shop: ' + props.shop;
      else if (props.tourism) sub = 'tourism: ' + props.tourism;
      html += '<strong>' + escapeHtml(title2) + '</strong>';
      if (sub) html += '<span>' + escapeHtml(sub) + '</span>';
      if (props.addr_street) html += '<span>' + escapeHtml(props.addr_street) + '</span>';
      if (props.opening_hours) html += '<span>' + escapeHtml(props.opening_hours) + '</span>';
    }
    tip.innerHTML = html;
    tip.hidden = false;
    if (map && lngLat) {
      var pt = map.project(lngLat);
      tip.style.left = (pt.x + 12) + 'px';
      tip.style.top = (pt.y + 12) + 'px';
    }
  }
  function hideHoverTip() {
    var tip = $('wsHoverTip');
    if (tip) { tip.hidden = true; tip.innerHTML = ''; }
  }

  function wireFilterPanel() {
    var btn = $('wsFilterBtn');
    var panel = $('wsFilterPanel');
    if (btn && panel) {
      btn.onclick = function () {
        var open = panel.hidden;
        panel.hidden = !open;
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
    }
    var boxes = document.querySelectorAll('#wsFilterPanel input[type="checkbox"]');
    Array.prototype.forEach.call(boxes, function (box) {
      var poi = box.getAttribute('data-poi');
      var ch = box.getAttribute('data-channel');
      var st = box.getAttribute('data-status');
      if (poi) box.checked = filters.poi[poi] !== false;
      if (ch) box.checked = filters.channels[ch] !== false;
      if (st) box.checked = filters.status[st] !== false;
      box.addEventListener('change', function () {
        if (poi) filters.poi[poi] = box.checked;
        if (ch) filters.channels[ch] = box.checked;
        if (st) filters.status[st] = box.checked;
        saveFilters();
        applyFilters();
      });
    });
    var dealerSel = $('wsFilterDealer');
    if (dealerSel) {
      dealerSel.value = String(filters.dealer || '');
      dealerSel.addEventListener('change', function () {
        filters.dealer = String(dealerSel.value || '');
        saveFilters();
        applyFilters();
        fitToFilteredAgents();
      });
    }
    var candToggle = $('wsCandidatesToggle');
    var candRadius = $('wsCandidatesRadius');
    if (candToggle) {
      candToggle.checked = !!filters.candidates.on;
      candToggle.addEventListener('change', function () { filters.candidates.on = !!candToggle.checked; saveFilters(); updateCandidates(); });
    }
    if (candRadius) {
      candRadius.value = String(filters.candidates.radius || 1000);
      candRadius.addEventListener('change', function () { filters.candidates.radius = Number(candRadius.value) || 1000; saveFilters(); updateCandidates(); });
    }
    var allBtn = $('wsFilterAll');
    if (allBtn) allBtn.onclick = function () {
      Object.keys(filters.poi).forEach(function (b) { filters.poi[b] = true; });
      Object.keys(filters.channels).forEach(function (c) { filters.channels[c] = true; });
      filters.status.inactive = true; filters.status.noTx = true; filters.status.blocked = true;
      filters.dealer = '';
      filters.candidates.on = false;
      var ds = $('wsFilterDealer'); if (ds) ds.value = '';
      var ct = $('wsCandidatesToggle'); if (ct) ct.checked = false;
      syncFilterCheckboxes();
      saveFilters();
      applyFilters();
      updateCandidates();
    };
    var noneBtn = $('wsFilterNone');
    if (noneBtn) noneBtn.onclick = function () {
      Object.keys(filters.poi).forEach(function (b) { filters.poi[b] = false; });
      Object.keys(filters.channels).forEach(function (c) { filters.channels[c] = false; });
      filters.status.inactive = false; filters.status.noTx = false; filters.status.blocked = false;
      filters.dealer = '';
      filters.candidates.on = false;
      var ds2 = $('wsFilterDealer'); if (ds2) ds2.value = '';
      var ct2 = $('wsCandidatesToggle'); if (ct2) ct2.checked = false;
      syncFilterCheckboxes();
      saveFilters();
      applyFilters();
      updateCandidates();
    };
  }
  function syncFilterCheckboxes() {
    var boxes = document.querySelectorAll('#wsFilterPanel input[type="checkbox"]');
    Array.prototype.forEach.call(boxes, function (box) {
      var poi = box.getAttribute('data-poi');
      var ch = box.getAttribute('data-channel');
      var st = box.getAttribute('data-status');
      if (poi) box.checked = !!filters.poi[poi];
      if (ch) box.checked = !!filters.channels[ch];
      if (st) box.checked = !!filters.status[st];
    });
  }
  function wireHover() {
    if (!map) return;
    var layers = ['agents-circle', 'agents-clusters', 'candidates-circle', 'hdx-poi-essential', 'hdx-poi-shops', 'label-boundary-state'];
    map.on('mousemove', function (e) {
      var feats = map.queryRenderedFeatures(e.point, { layers: layers.filter(function (id) { try { return !!map.getLayer(id); } catch (err) { return false; } }) });
      if (feats && feats.length) {
        showHoverTip(feats[0], e.lngLat);
      } else {
        hideHoverTip();
      }
    });
    map.on('mouseout', function () { hideHoverTip(); });
    map.on('click', 'agents-clusters', function (e) {
      var f = e.features && e.features[0];
      if (!f) return;
      var clusterId = f.properties.cluster_id;
      var src = map.getSource('agents');
      if (src && typeof src.getClusterExpansionZoom === 'function') {
        src.getClusterExpansionZoom(clusterId, function (err, zoom) {
          if (err) return;
          map.easeTo({ center: f.geometry.coordinates, zoom: zoom });
        });
      }
    });
    map.on('click', 'agents-circle', function (e) {
      var f = e.features && e.features[0];
      if (!f || !f.properties) return;
      var agent = lookupAgent(f.properties.code);
      if (agent) selectAgent(agent, true);
    });
  }

  function ensureMap() {
    if (map) return true;
    if (!AVAILABLE()) return false;
    loadFilters();
    if (maplibregl && typeof maplibregl.setRTLTextPlugin === 'function') {
      try { maplibregl.setRTLTextPlugin('js/mapbox-gl-rtl-text.js', function (err) { if (err) console.error('RTL text plugin failed to load', err); }, true); } catch (e) { /* ignore */ }
    }
    ensurePmtiles();
    var fallback = new maplibregl.LngLatBounds([FALLBACK_BOUNDS.minLng, FALLBACK_BOUNDS.minLat], [FALLBACK_BOUNDS.maxLng, FALLBACK_BOUNDS.maxLat]);
    /* Load the style JSON synchronously so sprite URLs can be made absolute:
       MapLibre requires absolute sprite URLs; the stored style keeps a root-relative
       path so hidden tests and offline serving both work. */
    var styleSpec = 'data/style.json';
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', styleSpec, false);
      xhr.send();
      if (xhr.status === 200) {
        var parsed = JSON.parse(xhr.responseText);
        if (parsed && Array.isArray(parsed.sprite)) {
          parsed.sprite = parsed.sprite.map(function (s) {
            if (s && typeof s.url === 'string' && s.url.indexOf('http') !== 0) {
              return Object.assign({}, s, { url: window.location.origin + s.url });
            }
            return s;
          });
        } else if (parsed && typeof parsed.sprite === 'string' && parsed.sprite.indexOf('http') !== 0) {
          parsed.sprite = window.location.origin + parsed.sprite;
        }
        styleSpec = parsed;
      }
    } catch (e) { /* fall back to URL style */ }
    map = new maplibregl.Map({
      container: 'mapWorkspaceCanvas',
      style: styleSpec,
      maxZoom: 18,
      minZoom: 2,
      attributionControl: false,
      bounds: fallback
    });
    try { map.addControl(new maplibregl.AttributionControl({ compact: false, customAttribution: ATTRIBUTION }), 'bottom-right'); } catch (e) { /* ignore */ }
    map.on('load', function () {
      addAgentLayers();
      ensureCandidateLayer();
      wireFilterAndHover();
      map.on('moveend', function () { if (filters.candidates.on) updateCandidates(); });
      // load bounds from sudan.geojson
      fetch('data/sudan.geojson').then(function (res) { return res.json(); }).then(function (data) {
        var box = computeBounds(data);
        if (box) {
          sudanBounds = new maplibregl.LngLatBounds([box.minLng, box.minLat], [box.maxLng, box.maxLat]);
        }
      }).catch(function () { /* fallback */ });
      if (!sudanBounds) sudanBounds = fallback;
      updateCandidates();
      updateZoomLevel();
    });
    map.on('zoomend', updateZoomLevel);
    map.on('moveend', updateZoomLevel);
    map.on('error', function (e) { if (typeof options.onError === 'function') { try { options.onError(e); } catch (err) { /* ignore */ } } });
    return true;
  }

  function selectAgent(agent, fly) {
    if (!agent) return;
    focusedCode = String(agent.code || '');
    showFocus(agent);
    var lat = finiteCoord(agent.latitude);
    var lng = finiteCoord(agent.longitude);
    if (fly && Number.isFinite(lat) && Number.isFinite(lng)) {
      var zoom = (rules.zoomForAgent && rules.zoomForAgent(agent)) || 14;
      if (!Number.isFinite(zoom)) zoom = 14;
      try { map.flyTo({ center: [lng, lat], zoom: zoom, duration: 900 }); } catch (e) { /* ignore */ }
    }
    renderInfoCard(agent);
  }

  function navigateTo(code) {
    var agent = lookupAgent(code);
    if (agent) selectAgent(agent, true);
  }

  function wireEvents() {
    if (wired) return;
    wired = true;
    var searchBtn = $('wsSearchBtn');
    if (searchBtn) searchBtn.onclick = function () {
      var root = $('mapWorkspace');
      var open = !(root && root.classList.contains('ws-search-open'));
      if (root) root.classList.toggle('ws-search-open', open);
      searchBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) { var inp = $('wsSearchInput'); if (inp) inp.focus(); }
    };
    var input = $('wsSearchInput');
    if (input) {
      input.addEventListener('input', function (event) { renderSearchResults(event.target.value); });
      input.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          activeIndex = event.key === 'ArrowDown' ? Math.min(searchMatches.length - 1, activeIndex + 1) : Math.max(0, activeIndex - 1);
          var box = $('wsSearchResults');
          if (box) Array.prototype.forEach.call(box.querySelectorAll('.ws-search-result'), function (button, index) {
            button.classList.toggle('is-active', index === activeIndex);
            button.setAttribute('aria-selected', index === activeIndex ? 'true' : 'false');
          });
        } else if (event.key === 'Enter') {
          event.preventDefault();
          chooseSearchResult(activeIndex < 0 ? 0 : activeIndex);
        } else if (event.key === 'Escape') {
          var b = $('wsSearchResults');
          if (b) b.hidden = true;
        }
      });
    }
    var results = $('wsSearchResults');
    if (results) results.addEventListener('click', function (event) {
      var button = event.target.closest ? event.target.closest('.ws-search-result') : null;
      if (button) chooseSearchResult(Number(button.dataset.index));
    });
    var zoomIn = $('wsZoomIn');
    if (zoomIn) zoomIn.onclick = function () { if (map) map.zoomIn(); };
    var zoomOut = $('wsZoomOut');
    if (zoomOut) zoomOut.onclick = function () { if (map) map.zoomOut(); };
    var reset = $('wsReset');
    if (reset) reset.onclick = function () {
      if (map) {
        var b = sudanBounds;
        if (!b) b = new maplibregl.LngLatBounds([FALLBACK_BOUNDS.minLng, FALLBACK_BOUNDS.minLat], [FALLBACK_BOUNDS.maxLng, FALLBACK_BOUNDS.maxLat]);
        try { map.fitBounds(b, { maxZoom: 5, padding: 40, duration: 800 }); } catch (e) { /* ignore */ }
      }
      focusedCode = null;
      if (map && map.getSource('agent-focus')) map.getSource('agent-focus').setData({ type: 'FeatureCollection', features: [] });
      var card = $('wsInfoCard');
      if (card) card.hidden = true;
    };
    var close = $('wsClose');
    if (close) close.onclick = function () { if (typeof options.onClose === 'function') options.onClose(); };
  }

  // wire filter panel + hover once the map exists
  function wireFilterAndHover() {
    wireFilterPanel();
    syncFilterCheckboxes();
    rebuildDealerFilter();
    wireHover();
    applyFilters();
  }

  function resize() {
    if (map) { try { map.resize(); } catch (e) { /* ignore */ } }
  }

  function update(next) {
    options = Object.assign({}, options, next || {});
    agents = options.agents || [];
    byCode = options.byCode || {};
    metrics = options.metrics || new Map();
    lookup = options.lookup || {};
    agentStatsByCode = buildAgentStats(options.daily || []);
    totalsByCode = rules.indexDailyTotals ? rules.indexDailyTotals(options.daily) : agentStatsByCode;
    if (!ensureMap()) return;
    if (!wired) wireEvents();
    if (map.loaded()) addAgentLayers();
    else map.once('load', addAgentLayers);
    if (!wired) { /* defer */ }
    try { wireFilterAndHover(); } catch (e) { /* ignore */ }
    if (focusedCode) {
      var agent = lookupAgent(focusedCode);
      if (agent) showFocus(agent);
    }
    var notice = $('wsNotice');
    if (notice) notice.hidden = true;
    var attr = $('wsAttribution');
    if (attr) attr.textContent = ATTRIBUTION;
    rebuildDealerFilter();
    applyFilters();
    buildLegend();
    updateZoomLevel();
  }

  window.MapLibreWorkspace = {
    AVAILABLE: AVAILABLE(),
    open: function (next) {
      options = Object.assign({}, options, next || {});
      var el = $('mapWorkspace');
      if (el) el.hidden = false;
      update(options);
      resize();
    },
    update: update,
    hide: function () {
      var el = $('mapWorkspace');
      if (el) el.hidden = true;
    },
    resize: resize,
    navigateTo: navigateTo
  };
}());
