const assert = require('node:assert/strict');
const { test } = require('node:test');
const { harness, nodes, text, flatten, at, normal, clock } = require('./helpers/home-transit-harness.cjs');
const rows = tree => nodes(tree).filter(node => node.type === 'View' && flatten(node.props.style).flexWrap === 'wrap' && node.props.accessible !== true);
const texts = tree => nodes(tree).filter(node => node.type === 'AppText');
const columns = row => row.props.children;
function mtrReading(h, up, down = [], line = 'TML', station = 'TIS') {
  const timestamp = '2026-11-30 12:20:00';
  return h.read(h.load('mtr-realtime').parseMtrForecast({ status: 1, sys_time: timestamp, curr_time: timestamp,
    data: { [`${line}-${station}`]: { curr_time: timestamp, sys_time: timestamp, UP: up, DOWN: down } } }, line, station));
}
const mtrTrain = (seq, minute, overrides = {}) => ({ seq: String(seq), dest: 'TUM', plat: '1',
  time: `2026-11-30 12:${String(20 + minute).padStart(2, '0')}:00`, ...overrides });
const platform = (platform_id, ...route_list) => ({ platform_id, route_list });
function assertPair(h, tree, mode, minutes) {
  assert.equal(rows(tree).length, 1, 'Ordinary direction stays in one compact row');
  const [info, eta] = columns(rows(tree)[0]);
  assert.equal(info.props.children.props.children.filter(node => node?.props).length, 3, 'Exactly station, mode/line, boarding direction/platform');
  assert.ok(texts(info)[1].props.children.includes(mode === 'mtr' ? h.labels.saved.categories.mtr : h.labels.saved.categories.lightRail));
  if (mode === 'light_rail') assert.ok(texts(info)[1].props.children.includes('751'));
  const times = texts(eta);
  assert.equal(times.length, minutes.length);
  const labels = mode === 'mtr' ? h.labels.mtr.nextTrains : h.labels.lightRail.nextTrains;
  times.forEach((node, i) => {
    assert.equal(node.props.children, labels.minutes(minutes[i]));
    assert.equal(node.props.variant, i === 0 ? 'title' : 'detail');
    assert.equal(node.props.tone, i === 0 ? 'primary' : 'muted');
    assert.equal(node.props.accessibilityLabel, h.labels.homeRailway[i === 0 ? 'firstEta' : 'secondEta'](labels.minutes(minutes[i])));
  });
  assert.ok(!text(eta).includes('月台') && !text(eta).includes('Platform'));
  assert.ok(text(info).includes(mode === 'mtr' ? h.labels.homeRailway.platform('1') : h.labels.homeRailway.platform(3)));
  const button = nodes(tree).find(node => node.type === 'Pressable');
  assert.equal(button.props.children.at(-1).props.name, 'chevron.right');
  assert.ok(flatten(button.props.style({ pressed: false })).minHeight >= 44);
}

for (const locale of ['zh-HK', 'en']) {
  test(`Railway cards share three left lines and two ranked right ETAs (${locale})`, () => {
    const h = harness(locale), favorites = normal(h);
    h.state.mtr = mtrReading(h, [mtrTrain(1, 4), mtrTrain(2, 8), mtrTrain(3, 10)]);
    h.state.lightRail = h.rail('430', [platform(3, h.train('友愛', 8), h.train('友愛', 4), h.train('友愛', 10))]);
    const before = JSON.stringify([h.state.mtr, h.state.lightRail]);
    for (const mode of ['mtr', 'light_rail']) assertPair(h, h.render(mode, favorites[mode]), mode, [4, 8]);
    assert.equal(JSON.stringify([h.state.mtr, h.state.lightRail]), before, 'Rendering does not mutate provider snapshots');
    h.state.lightRail = h.rail('380', [platform(1, h.train('天逸', 5), h.train('天逸', 9))]);
    const hung = h.render('light_rail', h.favorite('light_rail', '380', '1'));
    const [info, eta] = columns(rows(hung)[0]);
    assert.ok(text(info).includes(locale === 'en' ? 'Hung Shui Kiu' : '洪水橋'));
    assert.ok(text(info).includes(locale === 'en' ? 'Tin Yat' : '天逸'));
    assert.ok(text(info).includes(h.labels.homeRailway.platform(1)));
    assert.deepEqual(texts(eta).map(node => node.props.children), [h.labels.lightRail.nextTrains.minutes(5), h.labels.lightRail.nextTrains.minutes(9)]);
  });

  test(`One train omits the second slot; missing/expired trains never fabricate a second ETA (${locale})`, () => {
    const h = harness(locale), favorites = normal(h);
    for (const mode of ['mtr', 'light_rail']) {
      assertPair(h, h.render(mode, favorites[mode]), mode, [4]);
      h.state[mode === 'mtr' ? 'mtr' : 'lightRail'] = h.read({ kind: 'failed' });
      const failed = h.render(mode, favorites[mode]);
      assert.ok(text(failed).includes(h.labels.homeRailway.status.failed));
      assert.ok(!texts(failed).some(node => node.props.accessibilityLabel?.includes(locale === 'en' ? 'Second train' : '第二班')));
    }
    normal(h);
    h.state.now = { wall: at + 180000, monotonic: clock.monotonic + 180000 };
    for (const mode of ['mtr', 'light_rail']) {
      const tree = h.render(mode, favorites[mode]);
      assert.ok(text(tree).includes(h.labels.homeRailway.status.stale));
      assert.ok(!texts(tree).some(node => node.props.accessibilityLabel?.includes(locale === 'en' ? 'train ·' : '班 ·')));
    }
  });

  test(`Second train keeps exact route/direction filtering and original ordering (${locale})`, () => {
    const h = harness(locale), favorites = normal(h);
    h.state.mtr = mtrReading(h, [mtrTrain(3, 10), mtrTrain(1, 4), mtrTrain(2, 8)], [mtrTrain(1, 1, { dest: 'WKS', plat: '2' })]);
    assertPair(h, h.render('mtr', favorites.mtr), 'mtr', [4, 8]);
    h.state.lightRail = h.rail('430', [platform(3,
      h.train('天逸', 1), h.train('友愛', 2, { route_no: '705' }), h.train('友愛', 3, { stop: 1 }),
      h.train('友愛', '-', { time_ch: '未知', time_en: 'unknown' }), h.train('友愛', 8), h.train('友愛', 4))]);
    assertPair(h, h.render('light_rail', favorites.light_rail), 'light_rail', [4, 8]);
    const view = h.load('home-railway-eta').homeLightRailPreview(h.state.lightRail, clock, '751', favorites.light_rail);
    assert.equal(view.platforms[0].trains.length, 2);
    assert.ok(view.platforms[0].trains.every(train => train.route.code === '751' && !train.serviceIssue));
  });

  test(`Different MTR platforms, destinations and service types keep their own boarding labels (${locale})`, () => {
    const h = harness(locale), favorites = normal(h);
    h.state.mtr = mtrReading(h, [mtrTrain(1, 4), mtrTrain(2, 8, { plat: '2' })]);
    const byPlatform = rows(h.render('mtr', favorites.mtr)).slice(1);
    assert.equal(byPlatform.length, 2);
    byPlatform.forEach((row, i) => {
      const [info, eta] = columns(row);
      assert.ok(text(info).includes(h.labels.homeRailway.platform(String(i + 1))));
      assert.equal(texts(eta)[0].props.children, h.labels.mtr.nextTrains.minutes(i === 0 ? 4 : 8));
      assert.equal(texts(eta)[0].props.tone, i === 0 ? 'primary' : 'muted');
    });
    const eal = { ...favorites.mtr, lineId: 'EAL', stationId: 'HUH', directionId: 'UP' };
    h.state.mtr = mtrReading(h, [mtrTrain(1, 4, { dest: 'LOW', timeType: 'A' }),
      mtrTrain(2, 8, { dest: 'LMC', timeType: 'D', route: 'RAC' })], [], 'EAL', 'HUH');
    const branch = rows(h.render('mtr', eal)).slice(1);
    assert.equal(branch.length, 2);
    assert.ok(text(columns(branch[0])[0]).includes(locale === 'en' ? 'Lo Wu' : '羅湖'));
    assert.ok(text(columns(branch[1])[0]).includes(locale === 'en' ? 'Lok Ma Chau' : '落馬洲'));
    assert.ok(text(columns(branch[1])[0]).includes(h.labels.mtr.nextTrains.departure));
    assert.ok(text(columns(branch[1])[0]).includes(h.labels.mtr.nextTrains.viaRacecourse));
  });

  test(`Light Rail short services, boarding platforms, imminent trains and operator notes remain paired (${locale})`, () => {
    const h = harness(locale), favorites = normal(h);
    h.state.lightRail = h.rail('430', [platform(3, h.train('友愛', 4), h.train('兆康', 8, { dest_en: 'Siu Hong' }))]);
    let tree = h.render('light_rail', favorites.light_rail);
    assert.equal(rows(tree).length, 3);
    const short = columns(rows(tree)[2]);
    assert.ok(text(short[0]).includes(locale === 'en' ? 'Siu Hong' : '兆康'));
    assert.ok(text(short[0]).includes(h.labels.homeRailway.platform(3)));
    assert.equal(text(short[1]), h.labels.lightRail.nextTrains.minutes(8));
    h.state.lightRail = h.rail('430', [platform(3, h.train('友愛', 'Arriving'), h.train('友愛', 8)), platform(4, h.train('友愛', 2))]);
    tree = h.render('light_rail', favorites.light_rail);
    assert.equal(rows(tree).length, 1);
    assert.deepEqual(texts(columns(rows(tree)[0])[1]).map(node => node.props.children), [h.labels.lightRail.nextTrains.arriving, h.labels.lightRail.nextTrains.minutes(8)]);
    assert.ok(!text(tree).includes(h.labels.homeRailway.platform(4)), 'Existing nearest-platform selection is unchanged');
    h.state.lightRail = h.rail('430', [platform(3, h.train('友愛', 4, { routeRemarkEng2: 'Board at front', routeRemarkChi2: '前門上車' }), h.train('友愛', 8))]);
    assert.ok(text(h.render('light_rail', favorites.light_rail)).includes(locale === 'en' ? 'Board at front' : '前門上車'));
  });

  test(`Two-ETA Home cards retain scoped navigation, refresh registration and readable large text (${locale})`, async () => {
    const h = harness(locale), favorites = normal(h);
    h.state.mtr = mtrReading(h, [mtrTrain(1, 4), mtrTrain(2, 8)]);
    h.state.lightRail = h.rail('430', [platform(3, h.train('友愛', 4), h.train('友愛', 8))]);
    h.resize(320, 2.5);
    for (const mode of ['mtr', 'light_rail']) {
      const tree = h.render(mode, favorites[mode]);
      const action = nodes(tree).find(node => node.type === 'Pressable');
      action.props.onPress();
      assert.equal(h.pushes.at(-1).params.direction, favorites[mode].directionId);
      assert.ok(texts(tree).every(node => node.props.numberOfLines === undefined && node.props.maxFontSizeMultiplier === undefined));
      assert.equal(texts(columns(rows(tree)[0])[1]).length, 2);
    }
    await Promise.all(h.registrations.filter(fn => typeof fn === 'function').map(fn => fn()));
    assert.deepEqual(new Set(h.pulls), new Set(['mtr', 'light_rail']));
    assert.deepEqual(h.calls.map(call => call[0]), ['mtr', 'light_rail']);
  });
}

for (const locale of ['zh-HK', 'en']) {
  test(`Short railway boarding labels use a whole platform unit and content-sized ETA width (${locale})`, () => {
    const h = harness(locale), favorites = normal(h);
    const wks = { ...favorites.mtr, directionId: 'DOWN' };
    h.state.mtr = mtrReading(h, [], [mtrTrain(1, 4, { dest: 'WKS', plat: '2' }), mtrTrain(2, 8, { dest: 'WKS', plat: '2' })]);
    const cases = [['mtr', wks, locale === 'en' ? 'Towards Wu Kai Sha' : '往烏溪沙', '2']];
    for (const [mode, favorite, direction, platformId] of cases) {
      const tree = h.render(mode, favorite), [info, eta] = columns(rows(tree)[0]);
      const boarding = nodes(info).find(node => node.type === 'View' && node.props.accessible);
      assert.equal(boarding.props.accessibilityLabel, `${direction} · ${h.labels.homeRailway.platform(platformId)}`);
      const unit = texts(boarding).find(node => flatten(node.props.style).flexShrink === 0);
      assert.equal(text(unit), `· ${h.labels.homeRailway.platform(platformId)}`);
      assert.equal(unit.props.numberOfLines, undefined);
      assert.equal(flatten(eta.props.style).flexGrow, 0);
      assert.equal(flatten(eta.props.style).flexBasis, 'auto');
      assert.equal(flatten(info.props.style).flexGrow, 1);
    }
    for (const [stopId, directionId, name, platformId] of [['430', '2', '友愛', 3], ['380', '1', '天逸', 1]]) {
      h.state.lightRail = h.rail(stopId, [platform(platformId, h.train(name, 4), h.train(name, 8))]);
      const info = columns(rows(h.render('light_rail', h.favorite('light_rail', stopId, directionId)))[0])[0];
      const boarding = nodes(info).find(node => node.type === 'View' && node.props.accessible);
      const unit = texts(boarding).find(node => flatten(node.props.style).flexShrink === 0);
      assert.equal(text(unit), `· ${h.labels.homeRailway.platform(String(platformId))}`);
      if (locale === 'zh-HK') assert.ok(boarding.props.accessibilityLabel.startsWith(`往${name} · `));
    }
  });

  test(`Platform units preserve multi-platform identifiers, service context and natural long-text wrapping (${locale})`, () => {
    const h = harness(locale), favorites = normal(h);
    const eal = { ...favorites.mtr, lineId: 'EAL', stationId: 'HUH', directionId: 'UP' };
    h.state.mtr = mtrReading(h, [mtrTrain(1, 4, { dest: 'LMC', plat: '2/3', timeType: 'D', route: 'RAC' }),
      mtrTrain(2, 8, { dest: 'LMC', plat: '2/3', timeType: 'D', route: 'RAC' })], [], 'EAL', 'HUH');
    h.resize(320, 2.5);
    const tree = h.render('mtr', eal), [info, eta] = columns(rows(tree)[0]);
    const boarding = nodes(info).find(node => node.type === 'View' && node.props.accessible);
    assert.ok(boarding.props.accessibilityLabel.includes(h.labels.homeRailway.platform('2/3')));
    assert.ok(boarding.props.accessibilityLabel.includes(h.labels.mtr.nextTrains.viaRacecourse));
    assert.ok(boarding.props.accessibilityLabel.includes(h.labels.mtr.nextTrains.departure));
    assert.equal(flatten(boarding.props.style).flexWrap, 'wrap');
    assert.equal(texts(eta).length, 2);
    assert.ok(texts(info).every(node => node.props.numberOfLines === undefined && node.props.maxFontSizeMultiplier === undefined));
  });
}
