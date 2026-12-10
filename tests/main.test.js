'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.AgentRules = require('../js/agent-rules.js');
const Glue = require('../js/main.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

const geojson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'sudan-states.geojson'), 'utf8'));
const lookup = Glue.buildLookup(geojson.features);

check('parseCsv handles quoted commas, Arabic commas, BOM, CRLF', () => {
  const text = '\ufeffshortcode,note\r\n123,"a,b"\r\n456,"جوار السوق، مربع ١"\r\n789,"line1\nline2"\r\n';
  const rows = Glue.parseCsv(text);
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows[0].shortcode, '123');
  assert.strictEqual(rows[0].note, 'a,b');
  assert.strictEqual(rows[1].note, 'جوار السوق، مربع ١');
  assert.strictEqual(rows[2].note, 'line1\nline2');
});

check('canonicalState maps Arabic and English aliases to shapeNames', () => {
  assert.strictEqual(Glue.canonicalState('ولاية الخرطوم', lookup), 'Khartoum');
  assert.strictEqual(Glue.canonicalState('الولاية الشمالية', lookup), 'Northern');
  assert.strictEqual(Glue.canonicalState('ولاية الجزيرة', lookup), 'Gezira');
  assert.strictEqual(Glue.canonicalState('ولاية البحر الأحمر', lookup), 'Red Sea');
  assert.strictEqual(Glue.canonicalState('ولاية نهر النيل', lookup), 'River Nile');
  assert.strictEqual(Glue.canonicalState('AlJazirah', lookup), 'Gezira');
  assert.strictEqual(Glue.canonicalState('North Kurdufan', lookup), 'North Kordofan');
  assert.strictEqual(Glue.canonicalState('Khartoum', lookup), 'Khartoum');
  assert.strictEqual(Glue.canonicalState('Blue Nile', lookup), 'Blue Nile');
  assert.strictEqual(Glue.canonicalState('Unknown State', lookup), 'Unknown State');
});

check('computeMetrics aggregates per canonical state', () => {
  const agents = [
    { code: 'A1', name: 'One', entityType: 'POS', networkStatus: 'Active', state: 'ولاية الخرطوم', latitude: 15.5, longitude: 32.5, txnWallet: { status: '', balance: 10 } },
    { code: 'A2', name: 'Two', entityType: 'Merchant', networkStatus: 'Active', state: 'AlJazirah', latitude: 14.4, longitude: 33.5 },
    { code: 'A3', name: 'Three', entityType: 'POS', networkStatus: 'Inactive', state: 'Nowhere', latitude: 13, longitude: 30 }
  ];
  const daily = [
    { agentCode: 'A1', date: '2026-11-01', count: 5, value: 100, commission: 2 },
    { agentCode: 'A1', date: '2026-11-02', count: 0, value: 0, commission: 0 },
    { agentCode: 'ZZZ', date: '2026-11-01', count: 9, value: 999, commission: 9 }
  ];
  const ctx = Glue.computeMetrics(agents, daily, lookup);
  assert.strictEqual(ctx.byCode.get('a1').name, 'One');
  assert.strictEqual(ctx.daily.length, 2, 'unknown-code daily row filtered out');
  const kh = ctx.metrics.get('Khartoum');
  assert.strictEqual(kh.entities, 1);
  assert.strictEqual(kh.activeAgents, 1);
  assert.strictEqual(kh.independentPos, 1);
  assert.strictEqual(kh.txnCount, 5);
  assert.strictEqual(kh.txnValue, 100);
  assert.strictEqual(kh.transactingOutlets, 1);
  const gz = ctx.metrics.get('Gezira');
  assert.strictEqual(gz.entities, 1);
  assert.strictEqual(gz.merchants, 1);
  assert.strictEqual(gz.txnCount, 0);
  assert.strictEqual(ctx.metrics.get('Nowhere'), undefined);
  assert.ok(ctx.metrics.has('Kassala'), 'all geojson states registered');
  assert.strictEqual(ctx.lookup.khartoum, 'Khartoum', 'workspace lookup is flat normKey map');
});

check('aggregateTransactions sums per code+date and skips blanks', () => {
  const rows = [
    { shortcode: '6001', event_dt: '2026-11-01', 'Transactions Count': '3', 'Transactions Amount': '100.5', 'Charge Amount': '2' },
    { shortcode: '6001', event_dt: '2026-11-01', 'Transactions Count': '2', 'Transactions Amount': '50', 'Charge Amount': '1' },
    { shortcode: '6001', event_dt: '2026-11-02', 'Transactions Count': '1', 'Transactions Amount': '10', 'Charge Amount': '0' },
    { shortcode: '', event_dt: '2026-11-01', 'Transactions Count': '9' },
    { shortcode: '6002', event_dt: '', 'Transactions Count': '9' }
  ];
  const daily = Glue.aggregateTransactions(rows);
  assert.strictEqual(daily.length, 2);
  const first = daily.find(d => d.date === '2026-11-01');
  assert.strictEqual(first.count, 5);
  assert.strictEqual(first.value, 150.5);
  assert.strictEqual(first.commission, 3);
  assert.strictEqual(first.agentCode, '6001');
});

check('agentsFromRows normalizes, canonicalizes, drops missing coordinates', () => {
  const rows = [
    { shortcode: '6001', 'Agent / Office Name': 'Shop One', Latitude: '15.5', Longitude: '32.5', State: 'ولاية الخرطوم', 'Entity Type': 'POS', 'Network Status': 'Active', 'Locality / Nearby Settlement': 'Omdurman' },
    { shortcode: '6002', 'Agent / Office Name': 'No Coords', Latitude: '', Longitude: '32.5', State: 'ولاية كسلا', 'Entity Type': 'Merchant', 'Network Status': 'Active' }
  ];
  const result = Glue.agentsFromRows(rows, lookup);
  assert.strictEqual(result.agents.length, 1);
  assert.strictEqual(result.dropped, 1);
  assert.strictEqual(result.agents[0].code, '6001');
  assert.strictEqual(result.agents[0].state, 'Khartoum');
  assert.strictEqual(result.agents[0].locality, 'Omdurman');
});

check('agentsFromRows drops (0,0) and out-of-range coordinates', () => {
  const rows = [
    { shortcode: '7001', 'Agent / Office Name': 'Zero Zero', Latitude: '0', Longitude: '0', State: 'ولاية الخرطوم', 'Entity Type': 'POS', 'Network Status': 'Active' },
    { shortcode: '7002', 'Agent / Office Name': 'Too Far North', Latitude: '999', Longitude: '32.5', State: 'ولاية الخرطوم', 'Entity Type': 'POS', 'Network Status': 'Active' },
    { shortcode: '7003', 'Agent / Office Name': 'Edge Valid', Latitude: '21.0', Longitude: '38.0', State: 'ولاية الخرطوم', 'Entity Type': 'POS', 'Network Status': 'Active' }
  ];
  const result = Glue.agentsFromRows(rows, lookup);
  assert.strictEqual(result.agents.length, 1);
  assert.strictEqual(result.dropped, 2);
  assert.strictEqual(result.agents[0].code, '7003');
});

check('makeBasemapErrorHandler shows the notice exactly once', () => {
  const shown = [];
  const handler = Glue.makeBasemapErrorHandler(function (msg, ms) { shown.push([msg, ms]); });
  handler(new Error('tile fail'));
  handler(new Error('tile fail again'));
  assert.strictEqual(shown.length, 1);
  assert.ok(/Basemap/.test(shown[0][0]), shown[0][0]);
});

console.log(`all ${passed} checks passed`);
