'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const fixture = path.join(__dirname, 'fixtures/tram-realtime/2026-12-01');
const read = name => JSON.parse(fs.readFileSync(path.join(fixture, name), 'utf8'));
const source = fs.readFileSync(path.join(__dirname, '../src/tram-realtime-data.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exportsObject = {};
new Function('exports', 'require', 'fetch', compiled)(exportsObject, () => assert.fail('Pure contracts must not import dependencies'), () => assert.fail('Must not request data'));
const api = exportsObject;
const td = require('../assets/data/tram-static.json');
const rawMapping = require('../docs/audit-data/PHASE-6A-ETA1-TRAM-CROSSWALK.json');
const manifest = read('manifest.json');
const operators = api.parseTramOperatorDirectory(read('home.json'));
const visits = td.routes.flatMap(r => r.directions.flatMap(d => d.visits.map(([seq, stopId, pickDrop]) => ({
  key: `td:tram:route:${r.routeId}:${d.directionId}:${seq}`, stopId, pickDrop,
}))));
const context = { staticSourceVersion: td.sourceVersion, operatorSha256: manifest['home.json'].sha256,
  stops: td.stops.map(s => s.stopId), visits, operatorStops: operators, closedStopIds: [99313] };
const mapping = api.validateTramCrosswalk(rawMapping, context);
const clone = x => JSON.parse(JSON.stringify(x));
const etaContext = (file = 'eta-west.json') => ({ locCode: file.includes('hvt') ? 'HVT' : file.includes('east') ? '75E' : '76W',
  direction: file.includes('east') ? 'eastbound' : 'westbound', receivedAt: Date.parse(manifest[file].receivedAt), now: Date.parse(manifest[file].receivedAt) });
const normalize = (payload, c = {}) => api.normalizeTramEta(payload, { ...etaContext(), ...c });
function mutateEntry(change) { const p = read('eta-west.json'); p.data.etas = [Object.assign(p.data.etas[1], change)]; return p; }

test('evidence hashes, bytes and operator query records are reproducible without network', () => {
  for (const [name, evidence] of Object.entries(manifest)) {
    const bytes = fs.readFileSync(path.join(fixture, name));
    assert.equal(bytes.length, evidence.bytes); assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), evidence.sha256);
  }
  assert.equal(operators.length, 130);
  assert.equal(operators.filter(s => s.queryDirection === 'westbound').length, 66);
  assert.equal(operators.filter(s => s.queryDirection === 'eastbound').length, 64);
  assert.ok(Object.isFrozen(operators)); assert.ok(Object.isFrozen(operators[0].name));
});
test('directory rejects malformed, duplicate or invalid geometry records', () => {
  for (const change of [p => p.data.stations.eastbound.push(p.data.stations.eastbound[0]),
    p => p.data.stations.westbound[0].latitude = '', p => p.data.stations.westbound[0].longitude = 181,
    p => p.data.stations.eastbound[0].loc_code = '../x', p => p.success = false]) {
    const p = read('home.json'); change(p); assert.throws(() => api.parseTramOperatorDirectory(p));
  }
});
test('all 117 entities reviewed; 97 verified stops, 97 operator records, 374 of 415 boardable visits', () => {
  assert.equal(mapping.entries.length, 117);
  assert.equal(mapping.entries.filter(e => e.status === 'verified').length, 97);
  const resolved = visits.filter(v => api.resolveTramBoardingVisit(mapping, v));
  assert.equal(visits.filter(v => v.pickDrop !== 1).length, 415);
  assert.equal(resolved.length, 374);
  assert.equal(new Set(resolved.map(v => api.resolveTramBoardingVisit(mapping, v).key)).size, 97);
  assert.equal(rawMapping.coverage.byDirection.length, 12);
});
test('east/west identity uses explicit evidence even when the opposite platform is nearer', () => {
  const hill = visits.find(v => v.stopId === 99205 && v.pickDrop !== 1);
  assert.equal(api.resolveTramBoardingVisit(mapping, hill).locCode, '07E');
  assert.equal(api.resolveTramBoardingVisit(mapping, hill).queryDirection, 'eastbound');
  for (const e of rawMapping.entries.filter(e => e.status === 'verified')) {
    const b = e.bindings[0], c = e.candidates.find(c => c.operatorKey === b.operatorKey);
    assert.equal(c.chineseNameMatch, true); assert.equal(c.englishNameMatch, true); assert.ok(c.distanceMetres <= 50);
    assert.equal(c.tdNamedDirection, c.queryDirection); assert.equal(c.operatorDeclaredDirection.toLowerCase(), c.queryDirection);
  }
});
test('ambiguous, unmapped, closed, drop-off and branch visits never borrow another ETA', () => {
  for (const id of [99140, 99212, 99201, 99304, 99306, 99308, 99309, 99313]) {
    assert.ok(mapping.entries.find(e => e.tdStopId === id).status !== 'verified');
    for (const v of visits.filter(v => v.stopId === id)) assert.equal(api.resolveTramBoardingVisit(mapping, v), undefined);
  }
  const hvt = visits.filter(v => v.stopId === 99304);
  assert.ok(hvt.some(v => v.pickDrop === 1)); assert.ok(hvt.some(v => v.pickDrop === 2));
  for (const v of visits.filter(v => v.pickDrop === 1)) assert.equal(api.resolveTramBoardingVisit(mapping, v), undefined);
});
test('crosswalk rejects wrong versions, duplicate identities and invalid boarding references', () => {
  for (const change of [m => m.staticSourceVersion = 'next', m => m.operatorSha256 = 'other',
    m => m.entries.push(m.entries[0]), m => m.entries.pop(), m => m.entries[0].tdStopId = -1,
    m => m.entries.find(e => e.status === 'closed').status = 'verified',
    m => m.operatorStops[0].latitude = 0,
    m => m.entries.find(e => e.status === 'verified').bindings[0].boardingVisitKeys.push('missing'),
    m => m.entries.find(e => e.status === 'verified').bindings[0].boardingVisitKeys.push(visits.find(v => v.pickDrop === 1).key),
    m => { const es = m.entries.filter(e => e.status === 'verified'); es[1].bindings[0].operatorKey = es[0].bindings[0].operatorKey; }]) {
    const m = clone(rawMapping); change(m); assert.throws(() => api.validateTramCrosswalk(m, context));
  }
});
test('one TD entity can bind distinct reviewed direction records to distinct boarding visits', () => {
  const ops = operators.filter(o => o.locCode === 'HVT'); assert.equal(ops.length, 2);
  const vs = visits.filter(v => v.stopId === 99304 && v.pickDrop === 2);
  // Synthetic reviewed fixture proves schema capacity; it does not approve HVT in the real artifact.
  const m = { schemaVersion: 1, staticSourceVersion: 'test', operatorSha256: 'test', operatorStops: ops,
    entries: [{ tdStopId: 99304, status: 'verified', reason: 'synthetic only', bindings: ops.map((o, i) => ({ operatorKey: o.key, boardingVisitKeys: [vs[i].key] })) }] };
  const parsed = api.validateTramCrosswalk(m, { staticSourceVersion: 'test', operatorSha256: 'test', operatorStops: ops,
    stops: [99304], visits: vs, closedStopIds: [] });
  assert.notEqual(api.resolveTramBoardingVisit(parsed, vs[0]).key, api.resolveTramBoardingVisit(parsed, vs[1]).key);
});
test('real ACTUAL string minutes and zero are live forecasts/due, not already arrived', () => {
  const r = normalize(read('eta-west.json'));
  assert.equal(r.status, 'ready'); assert.deepEqual(r.entries.map(e => e.status), ['due', 'live', 'live']);
  assert.equal(r.entries[0].minutes, 1); // Absolute time is eight seconds ahead; no false zero countdown.
  assert.equal(r.sourceGeneratedAt, undefined); assert.equal(r.receivedAt, etaContext().receivedAt);
  assert.equal(r.entries[1].scheduledDepartureAt, undefined); assert.ok(!('debug' in r.entries[1]));
});
test('real SCHEDULED numeric minutes are planned departures and never live arrival', () => {
  for (const file of ['eta-hvt-west.json', 'eta-hvt-east.json']) {
    const r = api.normalizeTramEta(read(file), etaContext(file));
    assert.equal(r.status, 'ready');
    for (const e of r.entries) { assert.equal(e.status, 'scheduledDeparture'); assert.ok(e.scheduledDepartureAt); assert.equal(e.arrivalAt, undefined); }
  }
});
test('prior 6A0 ARRIVED observation stays explicit and never fabricates zero minutes', () => {
  const prior = require('../docs/audit-data/PHASE-6A0-TRAM-SOURCE-VERIFICATION.json');
  function find(x) { if (!x || typeof x !== 'object') return; if (x.data?.etas?.some(e => e.arriving_in === 'ARRIVED')) return x;
    for (const v of Object.values(x)) { const r = find(v); if (r) return r; } }
  const p = find(prior); assert.ok(p);
  const first = p.data.etas.find(e => e.arriving_in === 'ARRIVED');
  const at = api.parseTramHongKongTime(first.estimated_arrival_time);
  const r = api.normalizeTramEta(p, { locCode: p.data.current_station, direction: p.data.direction, now: at, receivedAt: at });
  assert.equal(r.entries.find(e => e.status === 'arrived').minutes, undefined);
  // receivedAt above is a deterministic replay clock, not represented as a historical collection timestamp.
});
test('null, empty, invalid numeric, unknown type and malformed timestamps never become valid ETA', () => {
  for (const change of [{ arriving_in: null }, { arriving_in: '' }, { arriving_in: -1 }, { arriving_in: 'NaN' },
    { arriving_in: false }, { eta_type: 'OTHER' }, { estimated_arrival_time: '2026-02-30 23:16:03' },
    { estimated_arrival_time: null }, { route_stations: ['OTHER'] }, { destination_code: null }]) {
    assert.equal(normalize(mutateEntry(change)).status, 'unreliable');
  }
  assert.equal(normalize('{bad JSON').status, 'unreliable');
});
test('empty, unavailable, HTTP, timeout and network failures retain distinct meanings', () => {
  const empty = read('eta-west.json'); empty.data.etas = [];
  assert.equal(normalize(empty).status, 'noForecast');
  assert.equal(normalize({ success: false }).status, 'unavailable');
  for (const httpStatus of [422, 429, 500]) assert.equal(normalize(null, { httpStatus }).status, 'requestFailed');
  assert.equal(normalize(null, { httpStatus: 503 }).status, 'unavailable');
  for (const failure of ['network', 'timeout', 'cancelled']) assert.equal(normalize(null, { failure }).status, 'requestFailed');
});
test('mismatched station/direction, aged cache and abnormal clock fail safely', () => {
  assert.equal(normalize(read('eta-west.json'), { locCode: '75E' }).status, 'unreliable');
  assert.equal(normalize(read('eta-west.json'), { direction: 'eastbound' }).status, 'unreliable');
  assert.equal(normalize(read('eta-west.json'), { now: etaContext().now + 90_001 }).status, 'stale');
  assert.equal(normalize(read('eta-west.json'), { now: NaN }).status, 'unreliable');
  assert.equal(normalize(read('eta-west.json'), { receivedAt: etaContext().now + 6000 }).status, 'unreliable');
  assert.equal(normalize(read('eta-west.json'), { receivedAt: etaContext().now - 3600_000, now: etaContext().now - 3600_000 }).status, 'unreliable');
  assert.equal(normalize(mutateEntry({ arriving_in: 1 }), { now: Date.parse('2026-12-01T15:16:04Z'), receivedAt: Date.parse('2026-12-01T15:15:03Z') }).status, 'stale');
});
test('HK parsing handles midnight, leap dates and is independent of device time zone', () => {
  assert.equal(api.parseTramHongKongTime('2026-12-02 00:01:00'), Date.parse('2026-12-01T16:01:00Z'));
  for (const t of ['2026-12-01 24:00:00', '2026-02-29 00:00:00', '2026-12-00 00:00:00', '2026-12-01T00:00:00Z']) assert.equal(api.parseTramHongKongTime(t), undefined);
  const old = process.env.TZ;
  try { for (const zone of ['Asia/Hong_Kong', 'America/Los_Angeles', 'Europe/London']) {
    process.env.TZ = zone; assert.equal(api.parseTramHongKongTime('2026-12-02 00:01:00'), 1796140860000);
    const payload = mutateEntry({ arriving_in: 2, estimated_arrival_time: '2026-12-02 00:01:00' });
    assert.equal(normalize(payload, { now: Date.parse('2026-12-01T15:59:00Z'), receivedAt: Date.parse('2026-12-01T15:59:00Z') }).entries[0].minutes, 2);
  } } finally { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; }
});
test('shared station forecasts and destination names cannot prove a static route', () => {
  const grouped = new Map();
  for (const v of visits) { const o = api.resolveTramBoardingVisit(mapping, v); if (o) grouped.set(o.key, [...(grouped.get(o.key) || []), v]); }
  assert.ok([...grouped.values()].some(vs => vs.length > 2));
  for (const code of ['SKT', 'WD', 'HVT', 'HVT_B', 'HVT_K', 'WM', 'WMT']) {
    const d = api.resolveTramDestination(code, rawMapping.destinations); assert.equal(d.scope, 'station'); assert.ok(!('routeId' in d));
  }
  assert.equal(api.resolveTramDestination('UNKNOWN', rawMapping.destinations), undefined);
  const r = normalize(mutateEntry({ destination_code: 'UNKNOWN', destination: 'Unverified' }));
  assert.equal(r.entries[0].destinationCode, 'UNKNOWN'); assert.ok(!('routeId' in r.entries[0]));
  const west = read('eta-hvt-west.json'), east = read('eta-hvt-east.json');
  assert.equal(west.data.etas[0].estimated_dep_time, east.data.etas[0].estimated_dep_time);
  assert.notDeepEqual(west.data.etas[0].route_stations, east.data.etas[0].route_stations);
});

test('route compatibility requires a complete reviewed path and destination, including short workings', () => {
  const e = normalize(read('eta-west.json')).entries[1];
  const path = e.routeStations;
  assert.equal(api.evaluateTramRouteCompatibility(e, { destinationCodes: ['KTT'] }), 'stationOnly');
  assert.equal(api.evaluateTramRouteCompatibility(e, { destinationCodes: ['KTT'], fullOperatorPath: path }), 'pathCompatible');
  assert.equal(api.evaluateTramRouteCompatibility(e, { destinationCodes: ['SKT'], fullOperatorPath: path }), 'stationOnly');
  assert.equal(api.evaluateTramRouteCompatibility(e, { destinationCodes: ['KTT'], fullOperatorPath: path.slice(0, -1) }), 'stationOnly');
  const short = normalize(read('eta-west.json')).entries[0];
  assert.equal(short.destinationCode, 'WD');
  assert.equal(api.evaluateTramRouteCompatibility(short, { destinationCodes: ['KTT'], fullOperatorPath: path }), 'stationOnly');
  // Multiple services can pass the same path proof; this is compatibility, never unique route attribution.
  assert.equal(api.evaluateTramRouteCompatibility(e, { destinationCodes: ['KTT'], fullOperatorPath: [...path] }), 'pathCompatible');
});
test('07E, 94W depot and ordinary Whitty Street are independent operator identities', () => {
  const hill = operators.find(o => o.locCode === '07E'), depot = operators.find(o => o.locCode === '94W');
  assert.equal(hill.name['zh-HK'], '山道'); assert.equal(depot.name['zh-HK'], '屈地街電車廠');
  assert.ok(!rawMapping.entries.some(e => e.bindings.some(b => b.operatorKey === depot.key)));
  const ordinary = visits.find(v => v.stopId === 99147 && v.pickDrop !== 1);
  assert.equal(api.resolveTramBoardingVisit(mapping, ordinary).locCode, '90W');
});
test('crosswalk directory identity comparison ignores JSON property insertion order', () => {
  const reordered = context.operatorStops.map(o => Object.fromEntries(Object.entries(o).reverse()));
  const checked = api.validateTramCrosswalk(rawMapping, { ...context, operatorStops: reordered });
  assert.equal(checked.entries.length, 117);
});

test('ETA3 response fixtures preserve hashes, terminus departure semantics and 04W uncertain source rows', () => {
  const fixtureDir = path.resolve(__dirname, 'fixtures/tram-realtime/2026-12-02');
  const manifest = require('./fixtures/tram-realtime/2026-12-02/manifest.json');
  const results = new Map();
  for (const [filename, evidence] of Object.entries(manifest)) {
    const bytes = fs.readFileSync(path.resolve(fixtureDir, filename));
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), evidence.sha256);
    assert.equal(bytes.length, evidence.bytes);
    const [locCode, direction] = new URL(evidence.url).pathname.split('/').slice(-2);
    const receivedAt = Date.parse(evidence.receivedAt);
    const response = JSON.parse(bytes);
    const result = api.normalizeTramEta(response, { locCode, direction, receivedAt, now: receivedAt });
    assert.equal(result.entries.length, response.data.etas.length);
    results.set(filename, { response, result });
  }
  for (const filename of ['KTT-eastbound.json', 'WMT-eastbound.json', 'CBT-westbound.json', 'SKT-westbound.json', 'NPT-westbound.json', 'WST-eastbound.json']) {
    const { result } = results.get(filename);
    assert.ok(result.entries.every(e => e.sourceType === 'SCHEDULED' && e.arrivalAt === undefined));
    assert.ok(result.entries.some(e => e.status === 'scheduledDeparture' || e.status === 'stale'));
  }
  const west = results.get('04W-westbound.json').result;
  assert.equal(west.entries[0].destinationCode, 'HVT');
  assert.deepEqual(west.entries.slice(1).map(e => [e.destinationCode, e.status]), [['WD', 'unreliable'], ['KTT', 'unreliable']]);
  const etas = (filename) => results.get(filename).response.data.etas;
  assert.ok(etas('65E-eastbound.json').some(e => e.route_stations.join('/') === '65E/67E/NPT'));
  assert.ok(etas('67E-eastbound.json').every(e => e.route_stations.join('/') === '67E/NPT'));
  assert.deepEqual(etas('106-westbound.json'), etas('106-eastbound.json'));
  assert.deepEqual(etas('HVT-westbound.json').map(e => e.estimated_dep_time), etas('HVT-eastbound.json').map(e => e.estimated_dep_time));
  assert.notDeepEqual(etas('HVT-westbound.json').map(e => e.route_stations), etas('HVT-eastbound.json').map(e => e.route_stations));
});
