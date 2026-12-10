/* Agent-network classification, filtering and aggregation rules.
   UMD: CommonJS for the Node parser/tests, window.AgentRules in the browser.
   No dependencies. Dates are normalized to YYYY-MM-DD; wallet values are snapshots
   and are never derived from daily transaction rows. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./location-rules.js'));
  else root.AgentRules = factory(root.LocationRules);
})(typeof self !== 'undefined' ? self : this, function (LocationRules) {
  'use strict';
  var Location = LocationRules || { normalizeLocation: function () { return null; } };

  const CHANNELS = ['Dealer POS', 'Independent POS', 'Merchant', 'Franchise', 'Dealer'];
  const DAY_MS = 86400000;
  const EXCEL_EPOCH_OFFSET = 25569; // 1970-01-01 in Excel serial days

  function pad2(value) { return String(value).padStart(2, '0'); }

  function text(value) {
    if (value === null || value === undefined) return '';
    return String(value).trim();
  }

  function number(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (value === null || value === undefined || value === '') return 0;
    const cleaned = String(value).replace(/[,%\s]/g, '');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function nullableNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    const parsed = Number(String(value).replace(/[,%\s]/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  }

  /* Read the first non-empty value from a row using one or more column aliases. */
  function field(row, keys) {
    if (!row || typeof row !== 'object') return '';
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      if (!Object.prototype.hasOwnProperty.call(row, key)) continue;
      const value = row[key];
      if (value === null || value === undefined) continue;
      if (typeof value === 'string' && value.trim() === '') continue;
      return value;
    }
    return '';
  }

  function dateKeyFromParts(year, month, day) {
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }

  /* Matches app.js/transaction-rules.js date handling: Date values use local parts,
     Excel serials use UTC, ISO strings are read directly. */
  function parseDateKey(value) {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return dateKeyFromParts(value.getFullYear(), value.getMonth() + 1, value.getDate());
    }
    if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 80000) {
      const date = new Date(Math.round((value - EXCEL_EPOCH_OFFSET) * DAY_MS));
      return dateKeyFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    }
    const raw = String(value).trim();
    if (!raw) return null;
    const iso = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (iso) return dateKeyFromParts(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return dateKeyFromParts(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
    }
    return null;
  }

  /* The current agent CSV names the identity column "shortcode"; older sheets
     use "Agent Code". Both are the same unique agent ID. */
  function agentCode(agent) { return text(field(agent, ['code', 'Agent Code', 'shortcode', 'Short Code'])); }
  function agentName(agent) { return text(field(agent, ['name', 'Agent / Office Name'])); }
  function agentEntityType(agent) { return text(field(agent, ['entityType', 'Entity Type'])); }
  function agentParentDealer(agent) { return text(field(agent, ['parentDealer', 'Parent Dealer Code'])); }
  function agentParentFranchise(agent) { return text(field(agent, ['parentFranchise', 'Parent Franchise Code'])); }
  function agentNetworkStatus(agent) { return text(field(agent, ['networkStatus', 'Network Status'])); }
  function agentState(agent) { return text(field(agent, ['state', 'State'])); }
  function agentStatePcode(agent) { return text(field(agent, ['statePcode', 'State P-Code'])); }

  function walletStatusOf(agent, directKey, column) {
    const direct = agent && agent[directKey];
    if (direct && typeof direct === 'object') return text(direct.status);
    return text(field(agent, [column]));
  }

  function readWallet(agent, directKey, prefix) {
    const direct = agent && agent[directKey];
    if (direct && typeof direct === 'object') {
      return {
        id: text(direct.id),
        status: text(direct.status),
        balance: number(direct.balance)
      };
    }
    return {
      id: text(field(agent, [`${prefix} Wallet ID`])),
      status: text(field(agent, [`${prefix} Wallet Status`])),
      balance: number(field(agent, [`${prefix} Wallet Balance (SDG)`]))
    };
  }

  function normalizeAgent(row) {
    const source = row && typeof row === 'object' && !Array.isArray(row) ? row : {};
    return {
      code: agentCode(source),
      name: agentName(source),
      entityType: agentEntityType(source),
      parentDealer: agentParentDealer(source),
      parentFranchise: agentParentFranchise(source),
      networkStatus: agentNetworkStatus(source),
      state: agentState(source),
      statePcode: agentStatePcode(source),
      locality: text(field(source, ['locality', 'Locality / Nearby Settlement', 'Nearest Town / City'])),
      latitude: nullableNumber(field(source, ['latitude', 'Latitude'])),
      longitude: nullableNumber(field(source, ['longitude', 'Longitude'])),
      locationVerified: text(field(source, ['locationVerified', 'Location Verified?'])),
      location: Location.normalizeLocation(source),
      txnWallet: readWallet(source, 'txnWallet', 'Transaction'),
      commWallet: readWallet(source, 'commWallet', 'Commission'),
      activationDate: parseDateKey(field(source, ['activationDate', 'Activation Date'])),
      deactivationDate: parseDateKey(field(source, ['deactivationDate', 'Deactivation Date'])),
      notes: text(field(source, ['notes', 'Notes']))
    };
  }

  /* Channel is driven by Entity Type. For POS rows, only the presence of a parent
     dealer decides Dealer POS vs Independent POS; an independent POS is never
     reclassified as a merchant. Code rules are a fallback for rows with no type. */
  function channelOf(agent) {
    const type = agentEntityType(agent).toLowerCase().replace(/[\s_-]+/g, ' ');
    const hasDealer = agentParentDealer(agent) !== '';

    if (type.includes('franchise')) return 'Franchise';
    if (type.includes('merchant')) return 'Merchant';
    if (type === 'dealer pos' || type === 'dealerpos') return 'Dealer POS';
    if (type === 'independent pos' || type === 'independentpos') return 'Independent POS';
    if (type.includes('pos') || type.includes('outlet')) return hasDealer ? 'Dealer POS' : 'Independent POS';
    if (type.includes('dealer')) return 'Dealer';

    const code = agentCode(agent);
    if (/^11/.test(code)) return 'Franchise';
    if (/^88\d{2}$/.test(code)) return 'Dealer';
    if (/^88/.test(code)) return hasDealer ? 'Dealer POS' : 'Independent POS';
    if (/^6000/.test(code)) return hasDealer ? 'Dealer POS' : 'Merchant';
    return 'Independent POS';
  }

  function isEmptyFilter(value) {
    return value === undefined || value === null || value === ''
      || (Array.isArray(value) && value.length === 0);
  }

  function matchesFilter(value, filter) {
    if (isEmptyFilter(filter)) return true;
    if (filter instanceof Set) return matchesFilter(value, Array.from(filter));
    if (Array.isArray(filter)) return filter.some(item => matchesFilter(value, item));
    const needle = text(filter).toLowerCase();
    if (!needle || needle === 'all') return true;
    return text(value).toLowerCase() === needle;
  }

  function pickFilter(filters, keys) {
    if (!filters || typeof filters !== 'object') return '';
    for (let index = 0; index < keys.length; index += 1) {
      const value = filters[keys[index]];
      if (value === null || value === undefined || value === '') continue;
      return value;
    }
    return '';
  }

  function resolveFilters(filters) {
    return {
      state: pickFilter(filters, ['state', 'stateName']),
      statePcode: pickFilter(filters, ['statePcode', 'stateCode', 'pcode']),
      channel: pickFilter(filters, ['channel', 'networkChannel']),
      entityType: pickFilter(filters, ['entityType']),
      parentDealer: pickFilter(filters, ['parentDealer', 'parentDealerCode', 'dealerCode']),
      networkStatus: pickFilter(filters, ['networkStatus']),
      txnWalletStatus: pickFilter(filters, ['txnWalletStatus', 'transactionWalletStatus']),
      commWalletStatus: pickFilter(filters, ['commWalletStatus', 'commissionWalletStatus']),
      search: pickFilter(filters, ['search', 'q', 'query']),
      from: pickFilter(filters, ['from', 'startDate', 'dateFrom', 'start']),
      to: pickFilter(filters, ['to', 'endDate', 'dateTo', 'end'])
    };
  }

  function hasAgentLevelFilter(filters) {
    return !isEmptyFilter(filters.state)
      || !isEmptyFilter(filters.statePcode)
      || !isEmptyFilter(filters.channel)
      || !isEmptyFilter(filters.entityType)
      || !isEmptyFilter(filters.parentDealer)
      || !isEmptyFilter(filters.networkStatus)
      || !isEmptyFilter(filters.txnWalletStatus)
      || !isEmptyFilter(filters.commWalletStatus)
      || !isEmptyFilter(filters.search);
  }

  function matchesSearch(agent, search) {
    const needle = text(search).toLowerCase();
    if (!needle) return true;
    return [agentCode(agent), agentName(agent), agentParentDealer(agent), agentParentFranchise(agent),
      agentState(agent), agentStatePcode(agent), text(field(agent, ['locality', 'Locality / Nearby Settlement', 'Nearest Town / City']))]
      .some(value => text(value).toLowerCase().includes(needle));
  }

  function filterAgents(agents, filters) {
    const rows = Array.isArray(agents) ? agents : [];
    const resolved = resolveFilters(filters);
    return rows.filter(agent => {
      if (!matchesFilter(agentState(agent), resolved.state)) return false;
      if (!matchesFilter(agentStatePcode(agent), resolved.statePcode)) return false;
      if (!matchesFilter(channelOf(agent), resolved.channel)) return false;
      if (!matchesFilter(agentEntityType(agent), resolved.entityType)) return false;
      if (!matchesFilter(agentParentDealer(agent), resolved.parentDealer)) return false;
      if (!matchesFilter(agentNetworkStatus(agent), resolved.networkStatus)) return false;
      if (!matchesFilter(walletStatusOf(agent, 'txnWallet', 'Transaction Wallet Status'), resolved.txnWalletStatus)) return false;
      if (!matchesFilter(walletStatusOf(agent, 'commWallet', 'Commission Wallet Status'), resolved.commWalletStatus)) return false;
      if (!matchesSearch(agent, resolved.search)) return false;
      return true;
    });
  }

  function toCodeSet(source) {
    if (source === undefined || source === null) return null;
    if (source instanceof Set) {
      return new Set(Array.from(source, value => text(value).toLowerCase()).filter(Boolean));
    }
    if (source instanceof Map) {
      return new Set(Array.from(source.keys(), key => text(key).toLowerCase()).filter(Boolean));
    }
    if (Array.isArray(source)) {
      return new Set(source
        .map(item => (item && typeof item === 'object' ? agentCode(item) : text(item)))
        .map(value => value.toLowerCase())
        .filter(Boolean));
    }
    if (typeof source === 'object') {
      if (Array.isArray(source.agents)) return toCodeSet(source.agents);
      return new Set(Object.keys(source).map(key => key.toLowerCase()).filter(Boolean));
    }
    const single = text(source).toLowerCase();
    return single ? new Set([single]) : null;
  }

  function codeSetFromFilters(filters) {
    if (!filters || typeof filters !== 'object') return null;
    if (filters.agentCodes !== undefined && filters.agentCodes !== null) return toCodeSet(filters.agentCodes);
    if (filters.codes !== undefined && filters.codes !== null) return toCodeSet(filters.codes);
    if (filters.agents !== undefined && filters.agents !== null) return toCodeSet(filters.agents);
    return null;
  }

  function dailyDate(row) { return parseDateKey(field(row, ['date', 'Date'])); }
  function dailyCode(row) { return text(field(row, ['agentCode', 'code', 'Agent Code'])); }
  function dailyCount(row) { return number(field(row, ['count', 'Daily Transaction Count'])); }
  function dailyValue(row) { return number(field(row, ['value', 'Daily Transaction Value (SDG)'])); }
  function dailyCommission(row) { return number(field(row, ['commission', 'Commission Credited (SDG)'])); }

  function matchesDateRange(date, from, to) {
    if (!from && !to) return true;
    if (!date) return false;
    const fromKey = parseDateKey(from);
    const toKey = parseDateKey(to);
    if (fromKey && date < fromKey) return false;
    if (toKey && date > toKey) return false;
    return true;
  }

  function filterDaily(daily, filters) {
    const rows = Array.isArray(daily) ? daily : [];
    const resolved = resolveFilters(filters);
    const codes = codeSetFromFilters(filters);
    const useRowAgentFields = codes === null && hasAgentLevelFilter(resolved);
    return rows.filter(row => {
      if (!matchesDateRange(dailyDate(row), resolved.from, resolved.to)) return false;
      if (codes !== null) {
        const code = dailyCode(row).toLowerCase();
        if (!code || !codes.has(code)) return false;
      }
      if (useRowAgentFields) {
        if (!matchesFilter(field(row, ['state', 'State']), resolved.state)) return false;
        if (!matchesFilter(field(row, ['statePcode', 'State P-Code']), resolved.statePcode)) return false;
        const rowType = agentEntityType(row);
        const rowChannel = field(row, ['channel', 'Channel', 'networkChannel']);
        if (!matchesFilter(rowChannel || (rowType ? channelOf(row) : ''), resolved.channel)) return false;
        if (!matchesFilter(agentEntityType(row), resolved.entityType)) return false;
        if (!matchesFilter(agentParentDealer(row), resolved.parentDealer)) return false;
        if (!matchesFilter(agentNetworkStatus(row), resolved.networkStatus)) return false;
      }
      return true;
    });
  }

  function aggregateKpis(agents, daily, filters) {
    const filteredAgents = filterAgents(agents, filters);
    const codes = new Set(filteredAgents.map(agent => agentCode(agent).toLowerCase()).filter(Boolean));
    const filteredDaily = filterDaily(daily, Object.assign({}, filters || {}, { agentCodes: codes }));
    let txnCount = 0;
    let txnValue = 0;
    let commissionCredited = 0;
    const outlets = new Set();
    filteredDaily.forEach(row => {
      const count = dailyCount(row);
      const code = dailyCode(row).toLowerCase();
      txnCount += count;
      txnValue += dailyValue(row);
      commissionCredited += dailyCommission(row);
      if (count > 0 && code) outlets.add(code);
    });
    const activeAgents = filteredAgents.filter(agent => agentNetworkStatus(agent).toLowerCase() === 'active').length;
    return {
      totalEntities: filteredAgents.length,
      transactingOutlets: outlets.size,
      activeAgents,
      inactiveAgents: filteredAgents.length - activeAgents,
      txnCount,
      txnValue,
      commissionCredited,
      avgTxnValue: txnCount > 0 ? txnValue / txnCount : 0
    };
  }

  function walletHealth(agents) {
    const rows = Array.isArray(agents) ? agents : [];
    const txn = { total: 0, active: 0, blocked: 0, inactive: 0, balance: 0 };
    const comm = { total: 0, active: 0, dormant: 0, inactive: 0, balance: 0 };
    rows.forEach(agent => {
      const txnWallet = readWallet(agent, 'txnWallet', 'Transaction');
      /* The agent CSV carries a balance but no wallet ID or status, so a
         reported balance also counts as a wallet. */
      if (txnWallet.id || txnWallet.status || txnWallet.balance) {
        txn.total += 1;
        txn.balance += txnWallet.balance;
        const status = txnWallet.status.toLowerCase();
        if (status === 'active') txn.active += 1;
        else if (status === 'blocked') txn.blocked += 1;
        else if (status === 'inactive') txn.inactive += 1;
      }
      const commWallet = readWallet(agent, 'commWallet', 'Commission');
      if (commWallet.id || commWallet.status || commWallet.balance) {
        comm.total += 1;
        comm.balance += commWallet.balance;
        const status = commWallet.status.toLowerCase();
        if (status === 'active') comm.active += 1;
        else if (status === 'dormant') comm.dormant += 1;
        else if (status === 'inactive') comm.inactive += 1;
      }
    });
    return { txn, comm };
  }

  function sortByDate(rows) {
    return rows.sort((a, b) => {
      if (a.date < b.date) return -1;
      if (a.date > b.date) return 1;
      return 0;
    });
  }

  function dailySeries(daily) {
    const rows = Array.isArray(daily) ? daily : [];
    const byDate = new Map();
    rows.forEach(row => {
      const date = dailyDate(row);
      if (!date) return;
      let entry = byDate.get(date);
      if (!entry) {
        entry = { date, count: 0, value: 0, commission: 0 };
        byDate.set(date, entry);
      }
      entry.count += dailyCount(row);
      entry.value += dailyValue(row);
      entry.commission += dailyCommission(row);
    });
    return sortByDate(Array.from(byDate.values()));
  }

  function channelPerformance(daily, agents) {
    const rows = Array.isArray(daily) ? daily : [];
    const directory = Array.isArray(agents) ? agents : [];
    const byCode = new Map();
    const present = new Set();
    directory.forEach(agent => {
      const code = agentCode(agent).toLowerCase();
      if (!code) return;
      const channel = channelOf(agent);
      byCode.set(code, { channel });
      present.add(channel);
    });
    const result = CHANNELS.filter(channel => present.has(channel))
      .map(channel => ({ channel, count: 0, value: 0, commission: 0 }));
    const byChannel = new Map(result.map(entry => [entry.channel, entry]));
    rows.forEach(row => {
      const agent = byCode.get(dailyCode(row).toLowerCase());
      if (!agent) return;
      const entry = byChannel.get(agent.channel);
      if (!entry) return;
      entry.count += dailyCount(row);
      entry.value += dailyValue(row);
      entry.commission += dailyCommission(row);
    });
    return result;
  }

  function topAgents(daily, agents, metric, limit) {
    const rows = Array.isArray(daily) ? daily : [];
    const directory = Array.isArray(agents) ? agents : [];
    const byCode = new Map();
    directory.forEach(agent => {
      const code = agentCode(agent);
      if (code) byCode.set(code.toLowerCase(), agent);
    });
    const totals = new Map();
    rows.forEach(row => {
      const key = dailyCode(row).toLowerCase();
      const agent = byCode.get(key);
      if (!agent) return;
      let entry = totals.get(key);
      if (!entry) {
        entry = {
          code: agentCode(agent),
          name: agentName(agent),
          channel: channelOf(agent),
          value: 0,
          count: 0
        };
        totals.set(key, entry);
      }
      entry.value += dailyValue(row);
      entry.count += dailyCount(row);
    });
    const key = metric === 'count' ? 'count' : 'value';
    const max = limit === undefined || limit === null ? 10 : Math.max(0, Math.floor(number(limit)));
    return Array.from(totals.values())
      .sort((a, b) => {
        if (b[key] !== a[key]) return b[key] - a[key];
        if (a.code === b.code) return 0;
        return a.code < b.code ? -1 : 1;
      })
      .slice(0, max)
      .map(entry => ({
        code: entry.code,
        name: entry.name,
        channel: entry.channel,
        value: entry.value,
        count: entry.count
      }));
  }

  function zeroTransactionAgents(agents, daily) {
    const rows = Array.isArray(daily) ? daily : [];
    const transacting = new Set();
    rows.forEach(row => {
      const code = dailyCode(row).toLowerCase();
      if (code && dailyCount(row) > 0) transacting.add(code);
    });
    return (Array.isArray(agents) ? agents : [])
      .filter(agent => !transacting.has(agentCode(agent).toLowerCase()));
  }

  function agentDailyHistory(daily, code) {
    const target = text(code).toLowerCase();
    if (!target) return [];
    return dailySeries((Array.isArray(daily) ? daily : [])
      .filter(row => dailyCode(row).toLowerCase() === target));
  }

  const AgentRules = {
    CHANNELS,
    parseDateKey,
    normalizeAgent,
    channelOf,
    filterAgents,
    filterDaily,
    aggregateKpis,
    walletHealth,
    dailySeries,
    channelPerformance,
    topAgents,
    zeroTransactionAgents,
    agentDailyHistory
  };

  return AgentRules;
});
