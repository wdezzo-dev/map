/* Pure network-map rules: zoom-level cutoffs and agent search ranking.
   UMD: CommonJS for Node tests, window.MapRules in the browser. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MapRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LEVELS = [
    { id: 'sudan', minZoom: 0, maxZoom: 6 },
    { id: 'state', minZoom: 7, maxZoom: 9 },
    { id: 'city', minZoom: 10, maxZoom: 13 },
    { id: 'agent', minZoom: 14, maxZoom: 22 }
  ];

  function zoomLevelFor(zoom) {
    var value = Number(zoom);
    if (!Number.isFinite(value)) return LEVELS[0].id;
    var clamped = Math.max(LEVELS[0].minZoom, Math.min(LEVELS[LEVELS.length - 1].maxZoom, value));
    for (var i = 0; i < LEVELS.length; i += 1) {
      if (clamped <= LEVELS[i].maxZoom) return LEVELS[i].id;
    }
    return LEVELS[LEVELS.length - 1].id;
  }

  function text(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  function rank(agent, needle) {
    var code = text(agent && agent.code).toLowerCase();
    if (code === needle && needle) return 0;
    if (code.indexOf(needle) === 0 && needle) return 1;
    if (code.indexOf(needle) !== -1 && needle) return 2;
    var fields = [agent && agent.name, agent && agent.parentDealer, agent && agent.locality, agent && agent.state];
    for (var i = 0; i < fields.length; i += 1) {
      if (text(fields[i]).toLowerCase().indexOf(needle) !== -1 && needle) return 3 + i;
    }
    return 99;
  }

  function matchesFor(agents, term, limit) {
    var needle = text(term).trim().toLowerCase();
    if (!needle) return [];
    var max = limit === undefined || limit === null ? 10 : Math.max(0, Math.floor(Number(limit) || 0));
    var rows = (Array.isArray(agents) ? agents : [])
      .map(function (agent) { return { agent: agent, score: rank(agent, needle) }; })
      .filter(function (row) { return row.score < 99; })
      .sort(function (a, b) {
        if (a.score !== b.score) return a.score - b.score;
        return text(a.agent && a.code).localeCompare(text(b.agent && b.code));
      })
      .slice(0, max)
      .map(function (row) { return row.agent; });
    return rows;
  }

  /* Blank/null coordinates are missing, not zero — zero would be a fabricated
     location in the Gulf of Guinea. Return NaN so callers must handle it. */
  function finiteCoord(value) {
    if (value === null || value === undefined || value === '') return NaN;
    var parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : NaN;
  }

  function zoomForAgent(agent) {
    var lat = finiteCoord(agent && agent.latitude);
    var lng = finiteCoord(agent && agent.longitude);
    return Number.isFinite(lat) && Number.isFinite(lng) ? 14 : null;
  }

  function agentByCode(index, code) {
    if (!index) return null;
    var key = String(code || '').trim().toLowerCase();
    if (typeof Map !== 'undefined' && index instanceof Map) return index.get(key) || null;
    return index[key] || null;
  }

  /* Which map layers are visible at each zoom level. Roads start one step
     after Sudan; place/city names only at the city level; focus at agent. */
  var LAYER_VISIBILITY = {
    sudan: { states: true, roads: false, places: false, clusters: false, focus: false },
    state: { states: true, roads: true, places: false, clusters: true, focus: false },
    city: { states: true, roads: true, places: true, clusters: true, focus: false },
    agent: { states: true, roads: true, places: true, clusters: true, focus: true }
  };
  function layerVisibilityFor(level) {
    return LAYER_VISIBILITY[level] || LAYER_VISIBILITY.sudan;
  }

  /* One pass over daily rows so agent tooltips/cards never rescan the whole
     workbook for every marker. Keys are lowercased agent codes. */
  function indexDailyTotals(daily) {
    const result = new Map();
    (Array.isArray(daily) ? daily : []).forEach(function (row) {
      const key = String(row && row.agentCode || '').trim().toLowerCase();
      if (!key) return;
      const entry = result.get(key) || { count: 0, value: 0 };
      entry.count += Number(row.count) || 0;
      entry.value += Number(row.value) || 0;
      result.set(key, entry);
    });
    return result;
  }

  function count(entry, key) { return Number(entry && entry[key]) || 0; }
  function stateLabelLines(entry) {
    return [
      count(entry, 'entities') + ' entities · ' + count(entry, 'activeAgents') + ' active · ' + count(entry, 'inactiveAgents') + ' inactive',
      count(entry, 'dealers') + ' dealers · ' + count(entry, 'dealerPos') + ' dealer POS · ' + count(entry, 'independentPos') + ' independent POS',
      count(entry, 'merchants') + ' merchants · ' + count(entry, 'franchises') + ' franchises'
    ];
  }

  return {
    LEVELS: LEVELS, zoomLevelFor: zoomLevelFor, matchesFor: matchesFor,
    zoomForAgent: zoomForAgent, finiteCoord: finiteCoord, agentByCode: agentByCode,
    layerVisibilityFor: layerVisibilityFor, stateLabelLines: stateLabelLines,
    indexDailyTotals: indexDailyTotals
  };
});
