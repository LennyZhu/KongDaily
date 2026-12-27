const assert = require('node:assert/strict');
const { test } = require('node:test');
const { harness, nodes, text, flatten, at, clock } = require('./helpers/home-transit-harness.cjs');

const platform = (platform_id, ...route_list) => ({ platform_id, route_list });
const graphics = tree => nodes(tree).filter(node => node.props.accessibilityElementsHidden
  && node.props.importantForAccessibility === 'no-hide-descendants');
const carCount = graphic => graphic.props.children.filter(child => child?.props?.children).length;
const etaLabels = tree => nodes(tree).filter(node => node.type === 'AppText' && /^(第一班|第二班|First train|Second train)/.test(node.props.accessibilityLabel));
const card = tree => nodes(tree).find(node => node.type === 'Pressable');

for (const [first, second] of [[1, 2], [2, 1], [1, 1], [2, 2]]) {
  test(`FB-05 Light Rail keeps ${first}-car / ${second}-car icons with their sorted arrival records`, () => {
    const h = harness();
    h.state.lightRail = h.rail('430', [platform(3,
      h.train('友愛', 12, { train_length: second }), h.train('友愛', 5, { train_length: first }))]);
    const tree = h.render('light_rail', h.favorite('light_rail', '430', '2'));
    assert.deepEqual(graphics(tree).map(carCount), [first, second]);
    const labels = etaLabels(tree);
    assert.deepEqual(labels.map(text), ['5 分鐘', '12 分鐘']);
    assert.deepEqual(labels.map(node => node.props.tone), ['primary', 'muted']);
    for (const [i, graphic] of graphics(tree).entries()) {
      assert.equal(graphic.props.accessible, false);
      assert.equal(graphic.props.accessibilityLabel, undefined);
      assert.equal(flatten(graphic.props.style).width, flatten(graphics(tree)[0].props.style).width);
      assert.ok(nodes(tree).some(node => node.type === 'View' && flatten(node.props.style).flexDirection === 'row'
        && node.props.children?.[0] === graphic && node.props.children?.[1] === labels[i]));
    }
  });
}

test('FB-05 equal-minute independent trains keep their length and source order', () => {
  const h = harness();
  h.state.lightRail = h.rail('430', [platform(3, h.train('友愛', 5, { train_length: 2 }), h.train('友愛', 5, { train_length: 1 }))]);
  const tree = h.render('light_rail', h.favorite('light_rail', '430', '2'));
  assert.deepEqual(etaLabels(tree).map(text), ['5 分鐘', '5 分鐘']);
  assert.deepEqual(graphics(tree).map(carCount), [2, 1]);
});

test('FB-05 optional and malformed car counts keep valid ETAs visible', () => {
  const h = harness();
  const favorite = h.favorite('light_rail', '380', '1');
  const known = h.train('天逸', 12, { train_length: 2 });
  for (const invalid of [undefined, null, '1', '2', false, {}, [], 0, -1, 1.5, 3, Infinity, NaN]) {
    h.state.lightRail = h.rail('380', [platform(1, h.train('天逸', 5, { train_length: invalid }), known)]);
    assert.deepEqual(h.state.lightRail.payload.platforms[0].trains.map(t => t.trainLength), [undefined, 2]);
    const tree = h.render('light_rail', favorite);
    assert.deepEqual(etaLabels(tree).map(text), ['5 分鐘', '12 分鐘']);
    assert.deepEqual(graphics(tree).map(carCount), [2]);
    assert.ok(!etaLabels(tree)[0].props.accessibilityLabel.includes('列車'));
  }
  h.state.lightRail = h.rail('380', [platform(1, known)]);
  const tree = h.render('light_rail', favorite);
  assert.deepEqual(etaLabels(tree).map(text), ['12 分鐘']);
  assert.deepEqual(graphics(tree).map(carCount), [2]);
});

for (const locale of ['zh-HK', 'en']) {
  test(`FB-05 card announces ETA and train length with their own directions and platforms (${locale})`, () => {
    const h = harness(locale);
    h.state.lightRail = h.rail('430', [
      platform(1, h.train('天逸', 8, { train_length: 1 })),
      platform(3, h.train('友愛', 4, { train_length: 2 }), h.train('兆康', 6, { dest_en: 'Siu Hong', train_length: 1 })),
    ]);
    const favorite = h.favorite('light_rail', '430', '2');
    const tree = h.render('light_rail', favorite);
    const legacy = h.render('light_rail', { ...favorite, directionId: undefined });
    const labels = h.labels.homeRailway;
    const minutes = h.labels.lightRail.nextTrains.minutes;
    const expected = [
      `${labels.towards(locale === 'en' ? 'Yau Oi' : '友愛')} · ${labels.platform('3')}. ${labels.firstEta(minutes(4))} · ${labels.trainLength[2]}`,
      `${labels.towards(locale === 'en' ? 'Siu Hong' : '兆康')} · ${labels.platform('3')}. ${labels.secondEta(minutes(6))} · ${labels.trainLength[1]}`,
      `${labels.towards(locale === 'en' ? 'Tin Yat' : '天逸')} · ${labels.platform('1')}. ${labels.firstEta(minutes(8))} · ${labels.trainLength[1]}`,
    ];
    assert.ok(expected.every(part => card(legacy).props.accessibilityLabel.includes(part)));
    assert.deepEqual(graphics(legacy).map(carCount), [2, 1, 1]);
    assert.ok(graphics(tree).length < graphics(legacy).length, 'Exact direction still excludes the opposing platform');
    assert.equal(nodes(legacy).filter(node => node.type === 'Pressable').length, 1);
    card(legacy).props.onPress();
    assert.equal(h.pushes.at(-1).params.id, '430');
  });
}

test('FB-05 imminent/departing forecasts keep their cars and failures or expiry omit them', () => {
  const h = harness();
  const favorite = h.favorite('light_rail', '380', '1');
  for (const [value, event, label] of [['Arriving', 'A', 'arriving'], ['Departing', 'D', 'departing'], ['-', 'A', 'atStop'], ['-', 'D', 'leaving']]) {
    h.state.lightRail = h.rail('380', [platform(1, h.train('天逸', value, { arrival_departure: event, train_length: 2 }))]);
    const tree = h.render('light_rail', favorite);
    assert.deepEqual(graphics(tree).map(carCount), [2]);
    assert.equal(etaLabels(tree)[0].props.children, h.labels.lightRail.nextTrains[label]);
  }
  h.state.now = { wall: at + 180000, monotonic: clock.monotonic + 180000 };
  assert.equal(graphics(h.render('light_rail', favorite)).length, 0);
  h.state.now = clock;
  for (const kind of ['failed', 'providerUnavailable', 'rateLimited', 'unsupported']) {
    h.state.lightRail = h.read({ kind });
    assert.equal(graphics(h.render('light_rail', favorite)).length, 0);
  }
  for (const routeList of [[], [h.train('天逸', 5, { stop: 1, train_length: 2 })], [h.train('天逸', 'bad time', { train_length: 2 })]]) {
    h.state.lightRail = h.rail('380', [platform(1, ...routeList)]);
    assert.equal(graphics(h.render('light_rail', favorite)).length, 0);
  }
});

test('FB-05 refresh uses the same subscription and the new records replace old consists', async () => {
  const h = harness('en');
  const favorite = h.favorite('light_rail', '430', '2');
  const forecast = lengths => h.rail('430', [platform(3, ...lengths.map((train_length, index) =>
    h.train('友愛', index + 4, { train_length })))]);
  h.state.lightRail = forecast([2, 1]);
  assert.deepEqual(graphics(h.render('light_rail', favorite)).map(carCount), [2, 1]);
  assert.deepEqual(h.calls, [['light_rail', '430', true]]);
  const [register, refresh] = h.registrations;
  assert.equal(h.registrations.length, 2, 'The harness records one registration and its callback');
  assert.equal(typeof register, 'function');
  await refresh();
  h.state.lightRail = forecast([1, undefined]);
  assert.deepEqual(graphics(h.render('light_rail', favorite)).map(carCount), [1]);
  assert.deepEqual(h.pulls, ['light_rail']);
});

for (const locale of ['zh-HK', 'en']) test('Light Rail detail pairs each ETA with the home car graphic and spoken length · ' + locale, () => {
  const h = harness(locale);
  const { LightRailNextTrains } = h.load('components/light-rail-next-trains');
  const { LightRailCars } = h.load('components/light-rail-cars');
  h.state.lightRail = h.rail('430', [platform(3,
    h.train('友愛', 'Arriving', { train_length: 2 }), h.train('友愛', 5, { train_length: 1 }),
    h.train('友愛', 8), h.train('友愛', 9, { train_length: 2, stop: 1 }))]);
  for (const directionService of [h.favorite('light_rail', '430', '2'), undefined]) {
    const tree = LightRailNextTrains({ stationId: '430', selectedRoute: '751', directionService });
    const rows = nodes(tree).filter(n => n.props.children?.[0]?.type === LightRailCars);
    assert.deepEqual(rows.map(r => r.props.children[0].props.length), [2, 1]);
    const labels = h.labels.lightRail.nextTrains;
    for (const [i, row] of rows.entries()) {
      const [icon, eta] = row.props.children;
      const value = i === 0 ? labels.arriving : labels.minutes(5);
      assert.equal(text(eta), value);
      assert.equal(eta.props.accessibilityLabel, value + ' · ' + h.labels.homeRailway.trainLength[icon.props.length]);
    }
    assert.ok(text(tree).includes(labels.minutes(8)));
  }
});
