/* Standalone Sudan Network Map glue for GitHub Pages.
   Loads built-in data, canonicalizes state names (Arabic CSV values included),
   computes per-state metrics, and drives window.MapLibreWorkspace.
   Pure helpers are exported for Node tests (UMD, like map-rules.js). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MainGlue = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Arabic remainder (after stripping the ولاية/الولاية prefix) -> shapeName.
     Mirrors tools/prepare_data.py ARABIC_STATE_ALIASES — keep in sync. */
  var ARABIC_STATE_ALIASES = {
    'الخرطوم': 'Khartoum',
    'الجزيرة': 'Gezira',
    'البحر الأحمر': 'Red Sea',
    'كسلا': 'Kassala',
    'القضارف': 'Gedaref',
    'نهر النيل': 'River Nile',
    'الشمالية': 'Northern',
    'سنار': 'Sennar',
    'النيل الأبيض': 'White Nile',
    'النيل الأزرق': 'Blue Nile',
    'جنوب كردفان': 'South Kordofan',
    'شمال كردفان': 'North Kordofan',
    'غرب كردفان': 'West Kordofan',
    'جنوب دارفور': 'South Darfur',
    'شمال دارفور': 'North Darfur',
    'شرق دارفور': 'East Darfur',
    'وسط دارفور': 'Central Darfur',
    'غرب دارفور': 'West Darfur'
  };

  /* Normalized English key -> shapeName. Mirrors tools/prepare_data.py. */
  var ENGLISH_STATE_ALIASES = {
    ajjazirah: 'Gezira', aljazirah: 'Gezira', gezira: 'Gezira',
    gedaref: 'Gedaref', alqadarif: 'Gedaref',
    bluenile: 'Blue Nile',
    centraldarfur: 'Central Darfur', eastdarfur: 'East Darfur',
    kassala: 'Kassala', khartoum: 'Khartoum',
    northdarfur: 'North Darfur',
    northkordofan: 'North Kordofan', northkurdufan: 'North Kordofan',
    northern: 'Northern', redsea: 'Red Sea',
    rivenile: 'River Nile', rivernile: 'River Nile',
    sennar: 'Sennar', southdarfur: 'South Darfur',
    southkordofan: 'South Kordofan', southkurdufan: 'South Kordofan',
    westdarfur: 'West Darfur',
    westkordofan: 'West Kordofan', westkurdufan: 'West Kordofan',
    whitenile: 'White Nile'
  };

  function normKey(value) {
    return String(value == null ? '' : value).toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function normArabic(value) {
    return String(value == null ? '' : value)
      .replace(/ـ/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ')
      .trim();
  }

  var ARABIC_NORMALIZED = {};
  Object.keys(ARABIC_STATE_ALIASES).forEach(function (key) {
    ARABIC_NORMALIZED[normArabic(key)] = ARABIC_STATE_ALIASES[key];
  });

  function buildLookup(features) {
    var byKey = {};
    var names = [];
    (features || []).forEach(function (feature) {
      var name = feature && feature.properties && feature.properties.shapeName;
      if (!name) return;
      names.push(name);
      byKey[normKey(name)] = name;
    });
    Object.keys(ENGLISH_STATE_ALIASES).forEach(function (key) {
      if (!byKey[key]) byKey[key] = ENGLISH_STATE_ALIASES[key];
    });
    var byArabic = {};
    Object.keys(ARABIC_NORMALIZED).forEach(function (key) {
      byArabic[key] = ARABIC_NORMALIZED[key];
    });
    return { byKey: byKey, byArabic: byArabic, names: names };
  }

  function canonicalState(raw, lookup) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return '';
    var byKey = lookup && lookup.byKey ? lookup.byKey : null;
    var byArabic = lookup && lookup.byArabic ? lookup.byArabic : ARABIC_NORMALIZED;
    var keyHit = byKey && byKey[normKey(text)];
    if (keyHit) return keyHit;
    var remainder = text.replace(/^(ولاية|الولاية)\s*/, '');
    var arabicHit = byArabic[normArabic(remainder)];
    if (arabicHit) return arabicHit;
    return ENGLISH_STATE_ALIASES[normKey(text)] || text;
  }

  /* RFC4180-ish CSV parser: quoted fields, embedded commas/newlines,
     doubled quotes, CRLF/LF, UTF-8 BOM. Header row becomes object keys. */
  function parseCsv(text) {
    var src = String(text == null ? '' : text).replace(/^\ufeff/, '');
    var rows = [];
    var field = '';
    var row = [];
    var inQuotes = false;
    var i = 0;
    function endField() { row.push(field); field = ''; }
    function endRow() { endField(); rows.push(row); row = []; }
    while (i < src.length) {
      var ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (src[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQuotes = false; i += 1; continue;
        }
        field += ch; i += 1; continue;
      }
      if (ch === '"' && field === '') { inQuotes = true; i += 1; continue; }
      if (ch === ',') { endField(); i += 1; continue; }
      if (ch === '\r') { i += 1; continue; }
      if (ch === '\n') { endRow(); i += 1; continue; }
      field += ch; i += 1;
    }
    if (field !== '' || row.length) endRow();
    var clean = rows.filter(function (r) { return r.length > 1 || (r[0] || '').trim() !== ''; });
    if (!clean.length) return [];
    var headers = clean[0].map(function (h) { return String(h).trim(); });
    return clean.slice(1).map(function (r) {
      var obj = {};
      headers.forEach(function (h, idx) { obj[h] = r[idx] != null ? r[idx] : ''; });
      return obj;
    });
  }

  function agentRules() {
    if (typeof window !== 'undefined' && window.AgentRules) return window.AgentRules;
    if (typeof globalThis !== 'undefined' && globalThis.AgentRules) return globalThis.AgentRules;
    return null;
  }

  function pickField(row, names) {
    if (!row || typeof row !== 'object') return '';
    for (var i = 0; i < names.length; i += 1) {
      var value = row[names[i]];
      if (value != null && String(value).trim() !== '') return value;
    }
    return '';
  }

  function toNumber(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    var parsed = Number(String(value == null ? '' : value).replace(/[,%\s]/g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function blankMetrics() {
    return {
      entities: 0, activeAgents: 0, inactiveAgents: 0, transactingOutlets: 0,
      dealers: 0, dealerPos: 0, independentPos: 0, merchants: 0, franchises: 0,
      txnCount: 0, txnValue: 0, commission: 0,
      txnWalletBalance: 0, commWalletBalance: 0, avgTxnValue: 0, mapped: 0, _codes: new Set()
    };
  }

  function computeMetrics(agents, daily, lookup) {
    var byKey = (lookup && lookup.byKey) || {};
    var names = (lookup && lookup.names) || [];
    var rules = agentRules();
    var allAgents = Array.isArray(agents) ? agents : [];
    allAgents.forEach(function (agent) {
      agent.state = canonicalState(agent.state, lookup);
    });
    var byCode = new Map();
    allAgents.forEach(function (agent) {
      var key = String((agent && agent.code) || '').trim().toLowerCase();
      if (key) byCode.set(key, agent);
    });
    var filteredDaily = (Array.isArray(daily) ? daily : []).filter(function (row) {
      return byCode.has(String((row && (row.agentCode || row.code)) || '').trim().toLowerCase());
    });
    var metrics = new Map();
    function ensure(name) {
      if (!metrics.has(name)) metrics.set(name, blankMetrics());
      return metrics.get(name);
    }
    names.forEach(ensure);
    allAgents.forEach(function (agent) {
      var canonical = byKey[normKey(agent.state)];
      if (!canonical) return;
      var entry = ensure(canonical);
      entry.entities += 1;
      if (String(agent.networkStatus == null ? '' : agent.networkStatus).trim().toLowerCase() === 'active') entry.activeAgents += 1;
      else entry.inactiveAgents += 1;
      var channel = rules && typeof rules.channelOf === 'function'
        ? rules.channelOf(agent)
        : String(agent.entityType || '');
      if (channel === 'Dealer') entry.dealers += 1;
      else if (channel === 'Dealer POS') entry.dealerPos += 1;
      else if (channel === 'Independent POS') entry.independentPos += 1;
      else if (channel === 'Merchant') entry.merchants += 1;
      else if (channel === 'Franchise') entry.franchises += 1;
      entry.txnWalletBalance += toNumber(agent.txnWallet && agent.txnWallet.balance);
      entry.commWalletBalance += toNumber(agent.commWallet && agent.commWallet.balance);
      if (Number.isFinite(agent.latitude) && Number.isFinite(agent.longitude)) entry.mapped += 1;
    });
    filteredDaily.forEach(function (row) {
      var code = String((row && (row.agentCode || row.code)) || '').trim().toLowerCase();
      var agent = byCode.get(code);
      if (!agent) return;
      var canonical = byKey[normKey(agent.state)];
      if (!canonical) return;
      var entry = ensure(canonical);
      var count = toNumber(row.count);
      entry.txnCount += count;
      entry.txnValue += toNumber(row.value);
      entry.commission += toNumber(row.commission);
      if (count > 0 && code) entry._codes.add(code);
    });
    metrics.forEach(function (entry) {
      entry.transactingOutlets = entry._codes.size;
      entry.avgTxnValue = entry.txnCount > 0 ? entry.txnValue / entry.txnCount : 0;
      delete entry._codes;
    });
    return { agents: allAgents, byCode: byCode, metrics: metrics, lookup: byKey, daily: filteredDaily };
  }

  function aggregateTransactions(rows) {
    var rules = agentRules();
    var byKey = new Map();
    (Array.isArray(rows) ? rows : []).forEach(function (row) {
      var code = String(pickField(row, ['shortcode', 'Shortcode', 'Agent Code', 'code'])).trim();
      var rawDate = pickField(row, ['event_dt', 'event date', 'date', 'transaction date']);
      var date = rules && typeof rules.parseDateKey === 'function'
        ? rules.parseDateKey(rawDate)
        : (/^\d{4}-\d{2}-\d{2}/.test(String(rawDate)) ? String(rawDate).slice(0, 10) : null);
      if (!code || !date) return;
      var mapKey = code.toLowerCase() + '|' + date;
      var entry = byKey.get(mapKey) || { date: date, agentCode: code, count: 0, value: 0, commission: 0 };
      entry.count += toNumber(pickField(row, ['Transactions Count', 'Transaction Count', 'Count']));
      entry.value += toNumber(pickField(row, ['Transactions Amount', 'Transaction Amount', 'Amount']));
      entry.commission += toNumber(pickField(row, ['Charge Amount', 'Commission Credited']));
      byKey.set(mapKey, entry);
    });
    return Array.from(byKey.values());
  }

  function agentsFromRows(rows, lookup) {
    var rules = agentRules();
    var agents = [];
    var dropped = 0;
    (Array.isArray(rows) ? rows : []).forEach(function (row) {
      var agent = rules && typeof rules.normalizeAgent === 'function' ? rules.normalizeAgent(row) : row;
      var lat = agent && agent.latitude != null ? agent.latitude : (agent && agent.lat);
      var lng = agent && agent.longitude != null ? agent.longitude : (agent && agent.lng);
      var latNum = lat == null ? NaN : Number(lat);
      var lngNum = lng == null ? NaN : Number(lng);
      if (!agent || !Number.isFinite(latNum) || !Number.isFinite(lngNum)
          || (latNum === 0 && lngNum === 0)
          || Math.abs(latNum) > 90 || Math.abs(lngNum) > 180) {
        dropped += 1;
        return;
      }
      agent.state = canonicalState(agent.state, lookup);
      agents.push(agent);
    });
    return { agents: agents, dropped: dropped };
  }

  function classifyCsv(name) {
    return /transactions/i.test(String(name || '')) ? 'transactions' : 'directory';
  }

  function loadCsvFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    return Promise.all(list.map(function (file) {
      return file.text().then(function (text) {
        return { kind: classifyCsv(file.name), name: file.name, rows: parseCsv(text) };
      });
    })).then(function (parsed) {
      var directoryRows = [];
      var transactionRows = [];
      parsed.forEach(function (p) {
        if (p.kind === 'transactions') transactionRows = transactionRows.concat(p.rows);
        else directoryRows = directoryRows.concat(p.rows);
      });
      return { directoryRows: directoryRows, transactionRows: transactionRows };
    });
  }

  /* ---- browser wiring ---- */

  var noticeTimer = null;
  function showNotice(message, ms) {
    var notice = document.getElementById('wsNotice');
    if (!notice) return;
    notice.textContent = message;
    notice.hidden = false;
    if (noticeTimer) window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(function () { notice.hidden = true; }, ms || 6000);
  }

  /* MapLibre fires 'error' per failed tile; surface that once, not per tile. */
  function makeBasemapErrorHandler(onShow) {
    var shown = false;
    return function () {
      if (shown) return;
      shown = true;
      onShow('Basemap tiles are unavailable right now (OpenFreeMap). Check your connection — streets and buildings may be missing, but agents and POIs still show.', 12000);
    };
  }

  function fetchJson(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error(url + ' HTTP ' + res.status);
      return res.json();
    });
  }

  function init() {
    var workspace = window.MapLibreWorkspace;
    if (!workspace || !workspace.AVAILABLE) return;

    var geoPromise = fetchJson('data/sudan-states.geojson')
      .then(function (geo) { return (geo && geo.features) || []; })
      .catch(function () { return []; });

    var builtInPromise = fetchJson('data/agents.json')
      .then(function (data) { return { agents: (data && data.agents) || [], daily: (data && data.daily) || [], failed: false }; })
      .catch(function () { return { agents: [], daily: [], failed: true }; });

    Promise.all([geoPromise, builtInPromise]).then(function (results) {
      var lookup = buildLookup(results[0]);
      var builtIn = results[1];
      var ctx = computeMetrics(builtIn.agents, builtIn.daily, lookup);
      workspace.open({
        agents: ctx.agents,
        byCode: ctx.byCode,
        metrics: ctx.metrics,
        lookup: ctx.lookup,
        daily: ctx.daily,
        onClose: function () { window.scrollTo({ top: 0 }); },
        onError: makeBasemapErrorHandler(function (msg, ms) { showNotice(msg, ms); })
      });
      /* After open(): workspace.update() hides #wsNotice, so any earlier
         notice would never be seen. */
      if (builtIn.failed) showNotice('Built-in data unavailable — use Load CSV.', 9000);
      window.requestAnimationFrame(function () { workspace.resize(); });

      var loadBtn = document.getElementById('wsLoadCsv');
      var input = document.getElementById('csvInput');
      if (loadBtn && input) {
        loadBtn.onclick = function () { input.click(); };
        input.onchange = function () {
          var files = input.files;
          if (!files || !files.length) return;
          loadCsvFiles(files).then(function (parsed) {
            var made = agentsFromRows(parsed.directoryRows, lookup);
            var daily = aggregateTransactions(parsed.transactionRows);
            var next = computeMetrics(made.agents, daily, lookup);
            workspace.update({
              agents: next.agents,
              byCode: next.byCode,
              metrics: next.metrics,
              lookup: next.lookup,
              daily: next.daily
            });
            showNotice('Loaded ' + made.agents.length + ' agents'
              + (made.dropped ? ' (' + made.dropped + ' dropped: missing coordinates)' : '')
              + ' from ' + files.length + ' CSV file' + (files.length > 1 ? 's' : '') + '.');
          }).catch(function (err) {
            showNotice('Could not load the selected CSV: ' + (err && err.message ? err.message : err), 9000);
          }).then(function () { input.value = ''; });
        };
      }
    });
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined'
      && document.getElementById && document.getElementById('mapWorkspace')) {
    window.addEventListener('load', init);
  }

  return {
    parseCsv: parseCsv,
    canonicalState: canonicalState,
    buildLookup: buildLookup,
    computeMetrics: computeMetrics,
    aggregateTransactions: aggregateTransactions,
    agentsFromRows: agentsFromRows,
    loadCsvFiles: loadCsvFiles,
    makeBasemapErrorHandler: makeBasemapErrorHandler,
    classifyCsv: classifyCsv,
    normKey: normKey,
    normArabic: normArabic
  };
});
