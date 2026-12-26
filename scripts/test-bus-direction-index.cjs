const assert = require('node:assert/strict');
const { test } = require('node:test');
const { harness } = require('./helpers/mtr-bus-harness.cjs');
const mapping = require('../assets/data/bus-service-mapping.json');
const index = require('../assets/data/nearby-stop-routes.json');
const seed = require('../assets/data/nearby-stops.json');
const mtr = require('../assets/data/mtr-bus-static.json');

function catalogue(h) {
  const rows = new Map();
  for (const { number, catalogue } of mapping.citybus) {
    const [orig_tc, orig_en, dest_tc, dest_en] = catalogue;
    rows.set(number, { co: 'CTB', route: number, orig_tc, orig_en, dest_tc, dest_en });
  }
  return h.load('bus-routes').parseBusCatalogue('citybus', { data: [...rows.values()] });
}

test('All verified Citybus directions agree across search, detail, map and ordered stop evidence', async t => {
  const h = harness(); t.after(h.close);
  const routes = catalogue(h);
  const { busSearchRoutes, busRouteIndexKey } = h.load('bus-service-mapping');
  const { busDetailChoices, readBusVariantEvidence } = h.load('bus-route-variants');
  const { readBusMapChoice } = h.load('bus-route-map');
  const { routeStopKey } = h.load('bus-stops');
  const evidence = await readBusVariantEvidence();
  const missing = mapping.provenance.directions.emptyBothBounds;
  assert.deepEqual([...routes.map(r => r.number), ...missing].sort(), seed.citybusRoutes);
  assert.equal(missing.length, 9);
  assert.equal(new Set(busSearchRoutes(routes).map(busRouteIndexKey)).size, 690);
  const counts = { O: 0, I: 0, OI: 0 };
  for (const raw of routes) {
    const expected = mapping.citybus.filter(r => r.number === raw.number);
    counts[expected.map(r => r.bound).join('')]++;
    const search = busSearchRoutes([raw]);
    const choices = busDetailChoices([raw]);
    assert.deepEqual(choices.map(c => c.catalogueRoute), search);
    for (const [bound, direction] of [['O', 'outbound'], ['I', 'inbound']]) {
      const row = expected.find(r => r.bound === bound);
      const choice = readBusMapChoice(raw, direction);
      if (!row) {
        assert.equal(choice, undefined);
        continue;
      }
      assert.equal(choice.identity.direction, direction);
      const display = choice.catalogueRoute.display;
      assert.deepEqual([display.destination.zh, display.destination.en], row.destination);
      assert.deepEqual([display.origin.zh, display.origin.en], row.origin);
      const entry = evidence.get(routeStopKey(choice.identity));
      assert.deepEqual(entry.destination, display.destination);
      assert.deepEqual(entry.stops.map(s => [s.seq, s.id]), row.stops);
    }
  }
  assert.deepEqual(counts, { O: 105, I: 5, OI: 290 });
  for (const route of [{ ...routes[0], number: missing[0] }, { ...routes[0], origin: { zh: '更改', en: 'Changed' } }]) {
    assert.deepEqual(busSearchRoutes([route]), [route]);
    assert.ok(busDetailChoices([route]).every(choice => !choice.catalogueRoute));
  }
  assert.equal(h.requests.length, 0);
});

test('Every boarding identity round-trips through the station index, including repeated visits and terminals', async t => {
  const h = harness(); t.after(h.close);
  const { readStationRoutes } = h.load('nearby-stop-routes');
  const { readBusVariantEvidence } = h.load('bus-route-variants');
  const { routeStopKey } = h.load('bus-stops');
  const evidence = await readBusVariantEvidence();
  const seen = new Set();
  for (const [source, total] of Object.entries({ kmbLwb: 36264, citybus: 17483, nlb: 1461, mtrBus: 899 })) {
    const ids = source === 'mtrBus' ? mtr.stops.map(s => s.id) : Object.keys(index.sources[source].stops);
    const coordinates = new Set(source === 'mtrBus' ? ids : seed.stops[source].map(s => s[0]));
    assert.deepEqual(ids.filter(id => !coordinates.has(id)), source === 'kmbLwb' ? ['A5CCD492A487E458'] : []);
    let count = 0;
    for (const id of ids) {
      const { routes } = await readStationRoutes(source, id);
      for (const route of routes) {
        const target = route.target;
        const stops = evidence.get(routeStopKey(target)).stops;
        assert.equal(target.stopId, id);
        assert.equal(stops.find(s => s.seq === target.stopSeq)?.id, id);
        assert.equal(route.terminalVisit, stops.at(-1).seq === target.stopSeq);
        assert.equal(route.repeatedVisit, stops.filter(s => s.id === id).length > 1);
        if (source === 'nlb') assert.equal(target.direction, undefined);
        assert.ok(!seen.has(route.id));
        seen.add(route.id);
        count++;
      }
    }
    assert.equal(count, total, source);
  }
  assert.equal(seen.size, [...evidence.values()].reduce((n, r) => n + r.stops.length, 0));
  assert.equal(h.requests.length, 0);
});

test('Existing nearby SQLite seed refreshes once and newly covered inbound-only stops work offline', async t => {
  const h = harness(); t.after(h.close);
  await h.load('database').getDatabase();
  h.db.exec("INSERT INTO nearby_bus_sources VALUES('citybus','older',1)");
  const n = h.load('nearby-bus-data');
  const first = await n.prepareNearbyBusIndex();
  assert.equal(index.capturedAt, seed.capturedAt);
  assert.equal(mapping.provenance.directions.capturedAt, seed.capturedAt);
  assert.equal(first.find(r => r.source === 'citybus').fetched_at, seed.capturedAt);
  const [, id] = mapping.citybus.find(r => r.number === '38S').stops[0];
  const stop = await n.readNearbyBusStop('citybus', id);
  const nearest = await n.readNearbyBusStops(stop, 200);
  const routes = await h.load('nearby-stop-routes').readNearbyRoutes(nearest);
  assert.ok(routes.some(({ route: { target }, stop }) => target.number === '38S' &&
    target.direction === 'inbound' && target.stopId === id && stop.distance === 0));
  const before = h.db.prepare('SELECT total_changes() n').get().n;
  await n.prepareNearbyBusIndex();
  assert.equal(h.db.prepare('SELECT total_changes() n').get().n, before);
  assert.equal(h.requests.length, 0);
});

for (const locale of ['zh-HK', 'en']) test('A11 detail keeps both directions and names before and after timeouts · ' + locale, async t => {
  const h = require('./helpers/bus-variant-harness.cjs').harness(locale, 'realData');
  t.after(h.close);
  const route = catalogue(h).find(r => r.number === 'A11');
  h.routes.push(route);
  await h.advance(seed.capturedAt + 10 * 86400000 - Date.now());
  await h.mount(route.id, { direction: 'inbound' }, false);
  assert.equal(h.names('TimelineRow').length, 22);
  assert.equal(h.requests.length, 2);
  const { BusFeedError } = h.load('bus-data');
  for (const request of h.requests) {
    assert.match(request.url, /route-stop\/CTB\/A11\/(inbound|outbound)$/);
    request.reject(new BusFeedError('timeout'));
  }
  await h.flush();
  assert.equal(h.names('RouteOption').length, 2);
  const rows = h.names('TimelineRow');
  assert.equal(rows.length, 22);
  assert.match(rows[0].props.name, /機場|Airport/i);
  assert.match(rows.at(-1).props.name, /北角碼頭|North Point/i);
  const copy = h.load('i18n').messages[locale];
  h.nodes().find(n => n.props.accessibilityLabel === copy.busMap.open).props.onPress();
  assert.equal(h.maps.at(-1).params.direction, 'inbound');
  h.direction('outbound');
  await h.flush();
  assert.equal(h.names('TimelineRow').length, 24);
  assert.match(h.names('TimelineRow')[0].props.name, /北角碼頭|North Point/i);
  assert.equal(h.requests.length, 2, 'No fan-out of per-stop requests');
  h.nodes().find(n => n.type === 'BusAction' && n.props.label === copy.bus.retry).props.onPress();
  await h.flush();
  assert.equal(h.requests.length, 4);
  for (const request of h.requests.slice(2)) {
    const dir = request.url.endsWith('/inbound') ? 'I' : 'O';
    const row = mapping.citybus.find(r => r.number === 'A11' && r.bound === dir);
    request.resolve({ data: row.stops.slice(1).map(([seq, stop]) => ({ co: 'CTB', route: 'A11', dir, seq, stop })) });
  }
  await h.flush();
  assert.equal(h.names('TimelineRow').length, 23, 'A successful update replaces the published snapshot');
});

test('Map respects the selected direction, newer cache and catalogue mismatch', async t => {
  const h = harness(); t.after(h.close);
  const raw = catalogue(h).find(r => r.number === 'A11');
  const { readBusMapChoice } = h.load('bus-route-map');
  const { readRouteStops } = h.load('bus-stop-data');
  const { identity, catalogueRoute } = readBusMapChoice(raw, 'inbound');
  assert.equal((await readRouteStops(identity, catalogueRoute)).stops.length, 22);
  assert.equal(await readRouteStops(identity, readBusMapChoice(raw, 'outbound').catalogueRoute), undefined);
  assert.equal(await readRouteStops(identity, { ...catalogueRoute, origin: { zh: '新', en: 'New' } }), undefined);
  const key = h.load('bus-stops').routeStopKey(identity);
  const payload = { data: [{ co: 'CTB', dir: 'I', seq: 1, stop: '001027', route: 'A11' }] };
  h.db.prepare('INSERT INTO bus_route_stop_cache VALUES(?,?,?)').run(key, seed.capturedAt + 1000, JSON.stringify(payload));
  assert.deepEqual((await readRouteStops(identity, catalogueRoute)).stops, [{ id: '001027', seq: 1 }]);
  assert.equal(h.requests.length, 0);
});
