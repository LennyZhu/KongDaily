const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const modules = new Map();
function load(name) {
  if (modules.has(name)) return modules.get(name).exports;
  const filename = join(__dirname, '..', 'src', name + '.ts');
  const module = { exports: {} };
  modules.set(name, module);
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  new Function('module', 'exports', 'require', outputText)(module, module.exports, (id) => {
    if (id === 'expo-sqlite') throw new Error('Unexpected SQLite dependency in pure bus projection');
    if (id.startsWith('@/')) return load(id.slice(2));
    if (id.startsWith('.')) return require(resolve(dirname(filename), id));
    return require(id);
  });
  return module.exports;
}

const { parseBusCatalogue } = load('bus-routes');
const { indexBusRouteGroups, groupBusRouteMatches, searchGroupedBusRoutes } = load('bus-route-groups');
const snapshot = require('../assets/data/nearby-stop-routes.json');
const evidence = require('../assets/data/bus-display-destinations.json');
const catalogueRows = snapshot.sources.kmbLwb.routes;
const sourceRows = (rows) => rows.map(([route, bound, service_type, dest_tc, dest_en]) => ({
  route, bound, service_type, dest_tc, dest_en, orig_tc: '原站', orig_en: 'Original stop',
}));
const airportRoutes = parseBusCatalogue('kmbLwb', { data: sourceRows(catalogueRows.filter(([route]) => route === 'A34'))
  .map((row) => ({
    ...row, orig_tc: row.bound === 'I' ? '機場(地面運輸中心)' : row.service_type === '1' || row.service_type === '3' ? '洪水橋(洪元路)' : '兆康路',
    orig_en: row.bound === 'I' ? 'AIRPORT (GROUND TRANSPORTATION CENTRE)' : row.service_type === '1' || row.service_type === '3' ? 'HUNG SHUI KIU (HUNG YUEN ROAD)' : 'Siu Hong Road',
  })) });
const ids = (routes) => routes.map(({ id }) => id).sort();
const groupsFor = (routes) => [...new Set(indexBusRouteGroups(routes).values())];

test('FB-06B A34 keeps all six exact services, two directions and matched short workings', () => {
  const index = indexBusRouteGroups(airportRoutes);
  const both = searchGroupedBusRoutes(airportRoutes, ' a３４ ', index);
  assert.equal(index.size, 6);
  assert.equal(both.length, 2);
  const inbound = both.find(({ route }) => route.direction === 'inbound');
  const outbound = both.find(({ route }) => route.direction === 'outbound');
  assert.deepEqual(ids(inbound.group.members), ['KMB-LWB:A34:I:1', 'KMB-LWB:A34:I:2']);
  assert.deepEqual(ids(outbound.group.members), ['KMB-LWB:A34:O:1', 'KMB-LWB:A34:O:2', 'KMB-LWB:A34:O:3', 'KMB-LWB:A34:O:4']);
  assert.equal(inbound.route.id, 'KMB-LWB:A34:I:1');
  assert.equal(outbound.group.defaultRoute.id, 'KMB-LWB:A34:O:1');
  assert.equal(outbound.route.id, outbound.group.defaultRoute.id);
  assert.deepEqual(new Set(outbound.group.members.map(({ origin }) => origin.zh)), new Set(['洪水橋(洪元路)', '兆康路']));
  for (const query of ['兆康路', 'Siu Hong Road']) {
    const [match, ...rest] = searchGroupedBusRoutes(airportRoutes, query, index);
    assert.equal(rest.length, 0);
    assert.equal(match.key, outbound.key);
    assert.equal(match.group, outbound.group);
    assert.deepEqual(ids(match.matchedRoutes), ['KMB-LWB:A34:O:2', 'KMB-LWB:A34:O:4']);
    assert.equal(match.route.id, 'KMB-LWB:A34:O:2');
  }
  assert.deepEqual(searchGroupedBusRoutes(airportRoutes, '不存在', index), []);
  const shortWorkingOnly = outbound.group.members.filter(({ serviceType }) => ['2', '4'].includes(serviceType));
  const [withoutTypeOne] = groupsFor(shortWorkingOnly);
  assert.deepEqual(ids(withoutTypeOne.members), ['KMB-LWB:A34:O:2', 'KMB-LWB:A34:O:4']);
  assert.equal(withoutTypeOne.defaultRoute.id, 'KMB-LWB:A34:O:2');
  assert.equal(withoutTypeOne.key, outbound.key);
});

test('FB-06B conservatively keeps different termini, changed labels and unknown services separate', () => {
  const routes = parseBusCatalogue('kmbLwb', { data: sourceRows(catalogueRows.filter(([route]) => ['37', '101', '219X', '224X'].includes(route))) });
  const index = indexBusRouteGroups(routes);
  assert.equal(index.get('KMB-LWB:37:O:1'), index.get('KMB-LWB:37:O:2'));
  assert.deepEqual(ids(index.get('KMB-LWB:37:O:1').members), ['KMB-LWB:37:O:1', 'KMB-LWB:37:O:2']);
  assert.equal(index.get('KMB-LWB:101:O:1'), index.get('KMB-LWB:101:O:9'));
  assert.equal(new Set(['1', '2', '3'].map((type) => index.get('KMB-LWB:101:O:' + type))).size, 3);
  assert.equal(groupsFor(routes.filter(({ number }) => number === '219X')).length, 2);
  assert.equal(index.get('KMB-LWB:224X:O:1'), index.get('KMB-LWB:224X:O:2'));
  assert.notEqual(index.get('KMB-LWB:224X:O:1'), index.get('KMB-LWB:224X:O:3'));
  assert(index.get('KMB-LWB:224X:O:3').terminalName?.zh);

  const a34 = airportRoutes.find(({ id }) => id === 'KMB-LWB:A34:O:2');
  const changed = { ...a34, destination: { ...a34.destination, en: a34.destination.en.toLowerCase() } };
  const unverified = { ...a34, serviceType: '5', id: 'KMB-LWB:A34:O:5' };
  const missingDefault = [changed, unverified, ...airportRoutes.filter(({ id }) => id === 'KMB-LWB:A34:O:4')];
  const results = searchGroupedBusRoutes(missingDefault, 'A34', indexBusRouteGroups(missingDefault));
  assert.equal(results.length, 3);
  assert(results.every(({ route, group }) => route === group.defaultRoute && route.direction === 'outbound'));
  assert.deepEqual(ids(results.map(({ route }) => route)), ids(missingDefault));
});

test('FB-06B fixed snapshot gives every valid route precisely one membership', () => {
  assert.equal(evidence.capturedAt, snapshot.capturedAt);
  const kmb = parseBusCatalogue('kmbLwb', { data: sourceRows(catalogueRows) });
  const ctb = parseBusCatalogue('citybus', { data: [...new Set(snapshot.sources.citybus.routes.map(([n]) => n))]
    .map((route) => ({ co: 'CTB', route, orig_tc: '起點', dest_tc: '終點' })) });
  const nlb = parseBusCatalogue('nlb', { routes: snapshot.sources.nlb.routes
    .map(([routeNo, , routeId, zh, en, , origZh, origEn]) => ({ routeNo, routeId, routeName_c: origZh + ' > ' + zh, routeName_e: origEn + ' > ' + en })) });
  const routes = [...kmb, ...ctb, ...nlb];
  assert.equal(routes.length, 1680);
  const groups = groupsFor(routes);
  const actual = groups.flatMap(({ members }) => members);
  assert.deepEqual(ids(actual), ids(routes));
  assert.equal(new Set(groups.map(({ key }) => key)).size, groups.length);
  assert.equal(new Set(actual).size, routes.length);
  assert.equal(groups.filter(({ defaultRoute }) => defaultRoute.source === 'citybus').length, ctb.length);
  assert(ctb.every(({ direction }) => direction === 'listed'));
  assert.equal(groups.filter(({ defaultRoute }) => defaultRoute.source === 'nlb').length, nlb.length);
  assert.equal(groupsFor(routes.filter(({ number }) => number === '10')).length, 2);
  assert(routes.some(({ number, source, direction, destination }) =>
    number === '10' && source === 'kmbLwb' && direction === 'outbound' && destination.zh.includes('循環')));
  for (const group of groups) {
    const route = group.defaultRoute;
    assert(group.members.includes(route));
    assert(group.members.every(({ source, number, direction, destination }) =>
      source === route.source && number === route.number && direction === route.direction
      && destination.zh === route.destination.zh && destination.en === route.destination.en));
  }
  const index = indexBusRouteGroups(routes);
  const reverseIndex = indexBusRouteGroups([...routes].reverse());
  for (const route of routes) {
    assert.equal(index.get(route.id).key, reverseIndex.get(route.id).key);
    assert.equal(index.get(route.id).defaultRoute.id, reverseIndex.get(route.id).defaultRoute.id);
  }
  const stopByRoute = new Map(catalogueRows.map(([number, bound, type, , , terminal]) => [`KMB-LWB:${number}:${bound}:${type}`, terminal]));
  for (const { members } of groups.filter(({ members }) => members.length > 1)) {
    assert.equal(new Set(members.map(({ id }) => stopByRoute.get(id))).size, 1);
  }
  const special = airportRoutes.find(({ id }) => id === 'KMB-LWB:A34:O:4');
  const other = airportRoutes.find(({ id }) => id === 'KMB-LWB:A34:I:2');
  const ranked = groupBusRouteMatches(indexBusRouteGroups(airportRoutes), [special, other, airportRoutes[2]]);
  assert.deepEqual(ranked.map(({ route }) => route.id), [special.id, other.id]);
});

module.exports = { load, airportRoutes };
