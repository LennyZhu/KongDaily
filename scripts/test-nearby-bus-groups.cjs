const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const ts = require('typescript');
const { performance } = require('node:perf_hooks');

const modules = new Map();
class BusFeedError extends Error {}
function load(name) {
  if (modules.has(name)) return modules.get(name).exports;
  const file = join(__dirname, '..', 'src', name + '.ts');
  const module = { exports: {} };
  modules.set(name, module);
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  new Function('module', 'exports', 'require', outputText)(module, module.exports, (id) => {
    if (id === '@/bus-data') return { BusFeedError, requestBusJson() { throw new Error('No network allowed'); } };
    if (id === '@/database') return { getDatabase() { throw new Error('No SQLite allowed'); } };
    if (id.startsWith('@/')) return load(id.slice(2));
    if (id.startsWith('.')) return require(resolve(dirname(file), id));
    if (id === 'expo-sqlite') throw new Error('No SQLite allowed');
    return require(id);
  });
  return module.exports;
}
const { groupNearbyBusRoutes, groupStationRoutes } = load('nearby-bus-groups');
const { readNearbyRoutes, readStationRoutes, nearbyRouteHref, stationEtaJobs } = load('nearby-stop-routes');
const { stopVisitKey, routeStopKey } = load('bus-stops');
const { distanceBetween } = load('nearby-bus-data');
const seed = require('../assets/data/nearby-stops.json');
const snapshot = require('../assets/data/nearby-stop-routes.json');
const seedMaps = Object.fromEntries(Object.entries(seed.stops).map(([source, rows]) => [source, new Map(rows.map(row => [row[0], row]))]));
function stop(source, id, distance = 0) {
  const row = seedMaps[source].get(id);
  assert(row, source + ':' + id);
  const [stop_id, name_zh, name_en, latitude, longitude, street_zh, street_en] = row;
  return { source, stop_id, name_zh, name_en, latitude, longitude, street_zh, street_en, distance };
}
const at = (id, distance) => stop('kmbLwb', id, distance);
const routeId = ({ target }) => target.source === 'kmbLwb'
  ? ['KMB-LWB', target.number, target.direction === 'outbound' ? 'O' : 'I', target.serviceType].join(':')
  : target.source === 'citybus' ? 'CTB:' + target.number : 'NLB:' + target.routeId;
const ids = (rows) => rows.map(({ route }) => route.id).sort();
const a34 = (rows) => rows.filter(({ route }) => route.target.number === 'A34');
function intact(raw, groups) {
  assert.deepEqual(ids(groups.flatMap(({ members }) => members)), ids(raw));
  assert.equal(new Set(groups.map(({ key }) => key)).size, groups.length);
  for (const group of groups) {
    assert(group.members.some(({ route, stop }) => route === group.route && stop === group.stop));
    if (group.key.startsWith('joint:')) {
      for (const member of group.members) {
        assert.equal(member.stop.stop_id, member.route.target.stopId);
        assert.equal(member.stop.source, member.route.target.source);
        assert.equal(load('bus-service-mapping').jointBoardingKey(member.route.target), group.key);
        verifyNavigation(member);
      }
      continue;
    }
    assert(group.members.every(({ route, stop }) =>
      route.target.source === group.route.target.source && stop.stop_id === group.stop.stop_id
      && route.target.stopId === group.route.target.stopId && route.target.number === group.route.target.number));
  }
}
function verifyNavigation(group) {
  const { target } = group.route;
  const href = nearbyRouteHref(target);
  assert.equal(href.params.routeId, routeId(group.route));
  assert.equal(href.params.stopId, group.stop.stop_id);
  assert.equal(href.params.stopSeq, String(target.stopSeq));
  const table = snapshot.sources[target.source];
  const variant = target.source === 'kmbLwb' ? target.serviceType : target.source === 'nlb' ? target.routeId : '';
  const bound = target.source === 'nlb' ? '' : target.direction === 'outbound' ? 'O' : 'I';
  const index = table.routes.findIndex(([number, b, v]) => number === target.number && b === bound && v === variant);
  assert(index >= 0);
  assert(table.stops[target.stopId].some(([i, seq]) => i === index && seq === target.stopSeq));
}

test('FB-06C A34 groups only real boarding variants at a shared stop and retains exact seq/navigation', async () => {
  const raw = a34(await readNearbyRoutes([at('229128E5EA86F3A2', 42)]));
  assert.equal(raw.length, 4);
  assert.deepEqual(raw.map(({ route }) => route.target.serviceType).sort(), ['1', '2', '3', '4']);
  const [group] = groupNearbyBusRoutes(raw);
  intact(raw, [group]);
  assert.equal(group.members.length, 4);
  assert.equal(group.route.target.serviceType, '1');
  assert.equal(group.route.target.stopSeq, 11);
  assert.deepEqual(new Set(group.members.map(({ route }) => route.target.stopSeq)), new Set([1, 11]));
  verifyNavigation(group);
  const [withoutTypeOne] = groupNearbyBusRoutes(raw.filter(({ route }) => route.target.serviceType !== '1'));
  assert.equal(withoutTypeOne.route.target.serviceType, '2');
  assert.equal(withoutTypeOne.route.target.stopSeq, 1);
  assert.equal(withoutTypeOne.key, group.key);
  verifyNavigation(withoutTypeOne);
  assert.equal(groupNearbyBusRoutes(raw), groupNearbyBusRoutes(raw));
  assert.equal(groupNearbyBusRoutes([...raw].reverse())[0].key, group.key);
  assert.equal(groupNearbyBusRoutes([...raw].reverse())[0].route.id, group.route.id);
});

test('FB-06C A34 special-only stations, return variants and differing nearest stops remain boardable', async () => {
  const expo = a34(await readNearbyRoutes([at('9C9F817064169CE7', 100)]));
  const expoGroups = groupNearbyBusRoutes(expo);
  intact(expo, expoGroups);
  assert.equal(expoGroups.length, 2);
  assert.deepEqual(expoGroups.flatMap(({ members }) => members.map(({ route }) => routeId(route))).sort(),
    ['KMB-LWB:A34:I:2', 'KMB-LWB:A34:O:3', 'KMB-LWB:A34:O:4']);
  assert.equal(expoGroups.find(({ route }) => route.target.direction === 'outbound').route.target.serviceType, '3');
  expoGroups.forEach(verifyNavigation);
  const gtc = a34(await readNearbyRoutes([at('1C7EDE6D51378E58', 50)]));
  assert.deepEqual(gtc.map(({ route }) => routeId(route)).sort(), ['KMB-LWB:A34:I:1', 'KMB-LWB:A34:I:2']);
  assert.equal(groupNearbyBusRoutes(gtc).length, 1);
  const hsk = at('E24E05B38AA2D28E', 10);
  const short = at('229128E5EA86F3A2', 120);
  const raw = a34(await readNearbyRoutes([hsk, short]));
  const groups = groupNearbyBusRoutes(raw);
  intact(raw, groups);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map(({ stop }) => [stop.stop_id, stop.distance]), [[hsk.stop_id, 10], [short.stop_id, 120]]);
  assert.deepEqual(groups.map(({ members }) => members.map(({ route }) => route.target.serviceType).sort()), [['1', '3'], ['2', '4']]);
  groups.forEach(verifyNavigation);
});

test('FB-06C distinct bays, destinations and operators never collapse through a shared name or position', async () => {
  const raw = a34(await readNearbyRoutes([at('229128E5EA86F3A2', 1)]));
  const first = raw[0], second = raw[1];
  const otherId = 'FFFFFFFFFFFFFFFF';
  const fakeStop = { ...second.stop, stop_id: otherId };
  const target = { ...second.route.target, stopId: otherId };
  const other = { stop: fakeStop, route: { ...second.route, target, id: stopVisitKey(target, { id: otherId, seq: target.stopSeq }) } };
  const ctbTarget = { source: 'citybus', number: 'A34', direction: 'outbound', stopId: '000001', stopSeq: 1 };
  const ctb = { stop: { ...first.stop, source: 'citybus', stop_id: '000001' },
    route: { ...first.route, id: stopVisitKey(ctbTarget, { id: '000001', seq: 1 }), target: ctbTarget } };
  const changed = { ...second, route: { ...second.route, destination: { zh: '不同終點', en: 'Another terminus' } } };
  const nlbTarget = { source: 'nlb', number: 'A34', routeId: '1', stopId: '1', stopSeq: 1 };
  const nlb = { stop: { ...first.stop, source: 'nlb', stop_id: '1' },
    route: { ...first.route, target: nlbTarget, id: stopVisitKey(nlbTarget, { id: '1', seq: 1 }) } };
  const nlbTarget2 = { ...nlbTarget, routeId: '2' };
  const nlb2 = { ...nlb, route: { ...nlb.route, target: nlbTarget2, id: stopVisitKey(nlbTarget2, { id: '1', seq: 1 }) } };
  assert.equal(groupNearbyBusRoutes([first, other, ctb, changed, nlb, nlb2]).length, 6);
});

test('FB-06C station summary keeps loops and alighting visits and consolidates the shared boarding direction', async () => {
  const { routes } = await readStationRoutes('kmbLwb', '229128E5EA86F3A2');
  const groups = groupStationRoutes(routes);
  assert.equal(groups, groupStationRoutes(routes));
  assert.equal(groups.filter(({ route }) => route.target.number === 'A34').length, 1);
  const circle = await readStationRoutes('nlb', '185');
  const repeated = circle.routes.filter(({ target }) => target.routeId === '71');
  assert.deepEqual(repeated.map(({ target }) => target.stopSeq), [4, 22]);
  assert(repeated.every(({ repeatedVisit }) => repeatedVisit));
  const repeatedGroups = groupStationRoutes(repeated);
  assert.equal(repeatedGroups.length, 2);
  assert.deepEqual(repeatedGroups.map(({ route }) => route.id), repeated.map(({ id }) => id));
  const nearby = await readNearbyRoutes([stop('nlb', '185')]);
  assert.deepEqual(nearby.filter(({ route }) => route.target.routeId === '71').map(({ route }) => route.target.stopSeq), [4, 22]);
  assert.equal(groupNearbyBusRoutes(nearby).filter(({ route }) => route.target.routeId === '71').length, 2);
  const terminal = await readStationRoutes('kmbLwb', '21466046C6868AA7');
  assert(terminal.routes.filter(({ target }) => target.number === 'A34').every(({ terminalVisit }) => terminalVisit));
  assert.equal(a34(await readNearbyRoutes([at('21466046C6868AA7')])).length, 0);
});

test('FB-06C all snapshot stops retain every exact station visit and every nearest boarding candidate once', async () => {
  let rawCount = 0, groupCount = 0;
  for (const [source, table] of Object.entries(snapshot.sources)) {
    for (const id of Object.keys(table.stops)) {
      const { routes } = await readStationRoutes(source, id);
      const groups = groupStationRoutes(routes);
      assert.deepEqual(groups.flatMap(({ members }) => members).map(({ id }) => id).sort(), routes.map(({ id }) => id).sort());
      assert.equal(new Set(groups.map(({ key }) => key)).size, groups.length);
      rawCount += routes.length; groupCount += groups.length;
    }
  }
  const allStops = Object.entries(seed.stops).flatMap(([source, rows]) => rows.map(([id], index) => stop(source, id, index + 1)));
  const raw = await readNearbyRoutes(allStops);
  const groups = groupNearbyBusRoutes(raw);
  intact(raw, groups);
  groups.forEach(verifyNavigation);
  assert(groups.every(({ members }) => members.every(({ route }) => !route.terminalVisit)));
  console.log('FB-06C full snapshot visits', rawCount, 'station groups', groupCount,
    'nearest raw candidates', raw.length, 'nearby groups', groups.length);
});

test('FB-06C landmark radii stay local and ordered, group reuse is constant-time, ETA URL budget cannot increase', async () => {
  const landmarks = load('nearby-bus-landmarks').nearbyBusLandmarks;
  for (const [name, point] of Object.entries(landmarks)) {
    for (const radius of [300, 500, 1000, 2000]) {
      const localStops = Object.entries(seed.stops).flatMap(([source, rows]) => rows.flatMap(([id]) => {
        const item = stop(source, id);
        item.distance = distanceBetween(point, item);
        return item.distance <= radius ? [item] : [];
      })).sort((a, b) => a.distance - b.distance);
      const raw = await readNearbyRoutes(localStops);
      const start = performance.now();
      const groups = groupNearbyBusRoutes(raw);
      const elapsed = performance.now() - start;
      intact(raw, groups);
      assert(groups.every(({ stop }) => stop.distance <= radius));
      assert.deepEqual(groups.map(({ stop }) => stop.distance), groups.map(({ stop }) => stop.distance).sort((a,b) => a-b));
      assert(stationEtaJobs(groups.map(({ route }) => route), 'zh-HK').length <= stationEtaJobs(raw.map(({ route }) => route), 'zh-HK').length);
      for (let repeat = 0; repeat < 5; repeat++) assert.equal(groupNearbyBusRoutes(raw), groups);
      if (radius === 500) console.log('FB-06C', name, radius, 'raw', raw.length, 'groups', groups.length, 'projection ms', elapsed.toFixed(3));
    }
  }
});
