const assert = require('node:assert/strict');
const { test } = require('node:test');
const { harness, nodes, text, flatten, at, clock, normal } = require('./helpers/home-transit-harness.cjs');

const actions = tree => nodes(tree).filter(node => node.type === 'Pressable');
const rows = tree => nodes(tree).filter(node => node.type === 'View' && flatten(node.props.style).flexWrap === 'wrap' && node.props.accessible !== true);
const platform = (platform_id, ...route_list) => ({ platform_id, route_list });

for (const locale of ['zh-HK', 'en']) {
  test(`Six real Home cards retain identity, one detail action and compact single-direction structure (${locale})`, () => {
    const h = harness(locale), favorites = normal(h);
    for (const [mode, favorite] of Object.entries(favorites)) {
      const tree = h.render(mode, favorite);
      assert.equal(actions(tree).length, 1, mode);
      const action = actions(tree)[0];
      assert.equal(action.props.accessibilityRole, 'button');
      assert.ok(flatten(action.props.style({ pressed: false })).minHeight >= 44);
      action.props.onPress();
      assert.ok(h.pushes.at(-1)?.pathname, mode);
      const before = h.pushes.length;
      for (const node of nodes(tree)) if (node.type === 'AppText') {
        assert.equal(node.props.numberOfLines, undefined, `${mode}: important text not clipped`);
        assert.equal(node.props.maxFontSizeMultiplier, undefined);
      }
      if (mode !== 'bus') {
        assert.equal(rows(tree).length, 1, `${mode}: identity and ETA in the same responsive row`);
        assert.ok(!nodes(tree).some(node => flatten(node.props.style).borderTopWidth > 0), 'No internal two-section divider');
        const [info, forecast] = rows(tree)[0].props.children;
        assert.ok(text(info)); assert.ok(text(forecast));
        assert.equal(flatten(forecast.props.style).alignItems, 'flex-end');
        assert.ok(nodes(tree).some(node => node.type === 'Icon' && node.props.name === 'chevron.right'));
      }
      assert.equal(h.pushes.length, before);
    }
    const lr = h.render('light_rail', favorites.light_rail);
    for (const value of ['751', locale === 'en' ? 'Tin Shui Wai' : '天水圍', h.labels.homeRailway.towards(locale === 'en' ? 'Yau Oi' : '友愛'),
      h.labels.homeRailway.platform(3), h.labels.lightRail.nextTrains.minutes(4)]) assert.ok(text(lr).includes(value), value);
    assert.ok(!text(lr).includes(h.labels.lightRail.nextTrains.arrival));
    h.state.lightRail = h.rail('380', [platform(1, h.train('天逸', 5))]);
    const hung = h.render('light_rail', h.favorite('light_rail', '380', '1'));
    for (const value of [locale === 'en' ? 'Hung Shui Kiu' : '洪水橋', locale === 'en' ? 'Tin Yat' : '天逸', h.labels.homeRailway.platform(1)]) assert.ok(text(hung).includes(value));
    assert.ok(!text(hung).includes(locale === 'en' ? 'Yau Oi' : '友愛'));
  });

  test(`Legacy multi-platform and multi-destination previews retain exact ETA pairings and notices (${locale})`, () => {
    const h = harness(locale); normal(h);
    h.state.lightRail = h.rail('380', [platform(1, h.train('天逸', 5, { routeRemarkChi2: '請留意月台', routeRemarkEng2: 'Check the platform' })),
      platform(2, h.train('友愛', 4, { arrival_departure: 'D' })), platform(3, h.train('友愛', 9))]);
    const tree = h.render('light_rail', { ...h.favorite('light_rail'), directionId: undefined });
    assert.ok(text(tree).includes(h.labels.railwayFavorites.legacyLabel));
    assert.equal(rows(tree).length, 3, 'Heading plus both existing platform predictions');
    const actual = rows(tree).slice(1).map(row => text(row));
    assert.ok(actual[0].includes(locale === 'en' ? 'Yau Oi' : '友愛'));
    assert.ok(actual[0].includes(h.labels.homeRailway.platform(2)));
    assert.ok(actual[0].includes(h.labels.lightRail.nextTrains.minutes(4)));
    assert.ok(actual[0].includes(h.labels.lightRail.nextTrains.departure));
    assert.ok(actual[1].includes(locale === 'en' ? 'Tin Yat' : '天逸'));
    assert.ok(actual[1].includes(h.labels.homeRailway.platform(1)));
    assert.ok(text(tree).includes(locale === 'en' ? 'Check the platform' : '請留意月台'));
    assert.ok(text(tree).includes(h.labels.homeRailway.morePredictions));
    const mtr = h.render('mtr', { ...h.favorite('mtr'), directionId: undefined });
    assert.equal(rows(mtr).length, 3);
    assert.ok(text(rows(mtr)[1]).includes(locale === 'en' ? 'Tuen Mun' : '屯門'));
    assert.ok(text(rows(mtr)[2]).includes(locale === 'en' ? 'Wu Kai Sha' : '烏溪沙'));
    assert.ok(text(rows(mtr)[1]).includes(h.labels.homeRailway.platform('1')));
    assert.ok(text(rows(mtr)[2]).includes(h.labels.homeRailway.platform('2')));
  });

  test(`Railway arriving, missing, suspended and expired states keep the saved direction without reverse ETA (${locale})`, () => {
    const h = harness(locale); normal(h);
    const favorite = h.favorite('light_rail', '430', '2');
    h.state.lightRail = h.rail('430', [platform(3, h.train('友愛', 'Arriving'))]);
    assert.ok(text(h.render('light_rail', favorite)).includes(h.labels.lightRail.nextTrains.arriving));
    for (const [payload, expected] of [[{ kind: 'failed' }, h.labels.homeRailway.status.failed],
      [{ kind: 'providerUnavailable' }, h.labels.homeRailway.status.providerUnavailable]]) {
      h.state.lightRail = h.read(payload);
      const content = text(h.render('light_rail', favorite));
      assert.ok(content.includes(expected));
      assert.ok(content.includes(locale === 'en' ? 'Yau Oi' : '友愛'));
    }
    h.state.lightRail = h.rail('430', [platform(1, h.train('天逸', 1))]);
    assert.ok(text(h.render('light_rail', favorite)).includes(h.labels.railwayFavorites.noDirectionPredictions));
    h.state.lightRail = h.rail('430', [platform(3, h.train('友愛', 4))]);
    h.state.now = { wall: at + 180000, monotonic: clock.monotonic + 180000 };
    const stale = text(h.render('light_rail', favorite));
    assert.ok(stale.includes(h.labels.homeRailway.status.stale));
    assert.ok(!stale.includes(h.labels.lightRail.nextTrains.minutes(4)));
  });

  test(`Tram retains three source rows, destination pairing, WST scheduled departures and safe fallbacks (${locale})`, () => {
    const h = harness(locale), favorites = normal(h);
    const duplicate = { status: 'live', destination: '筲箕灣', minutes: 3, arrivalAt: at + 180000 };
    h.state.tram.entries = [duplicate, duplicate, { status: 'due', destination: '北角', arrivalAt: at }, duplicate];
    const tree = h.render('tram', favorites.tram);
    assert.equal(rows(tree).length, 3);
    assert.equal(text(tree).split(h.labels.tram.eta.minutes(3)).length - 1, 2, 'Equal-minute source records are not deduplicated');
    assert.ok(text(rows(tree)[2]).includes(h.labels.tram.eta.due));
    assert.ok(text(rows(tree)[2]).includes('北角'));
    const wst = h.load('tram-favorite-identity').tramFavoriteOptions(99313)[0];
    h.state.tram.entries = [{ status: 'scheduledDeparture', destination: '北角', scheduledDepartureAt: at + 5 * 60000 }];
    assert.ok(text(h.render('tram', wst)).includes(h.labels.tram.eta.scheduled + ' 12:25'));
    assert.ok(!text(h.render('tram', wst)).includes(h.labels.tram.eta.minutes(5)));
    h.state.tram.entries[0].scheduledDepartureAt = at + 86400000;
    assert.ok(text(h.render('tram', wst)).includes('2026-12-01 12:20'));
    h.state.tram.status = 'stale';
    assert.ok(text(h.render('tram', wst)).includes(h.labels.tram.eta.stale));
    h.state.etaEnabled = false;
    const before = h.calls.length;
    assert.ok(text(h.render('tram', wst)).includes(h.labels.tram.eta.homeUnsupported));
    assert.equal(h.calls.length, before, 'Gate disables the same ETA hook');
    h.state.etaEnabled = true; h.state.closed = true;
    assert.ok(text(h.render('tram', wst)).includes(h.labels.tram.status.temporarily_closed));
    assert.equal(h.calls.length, before, 'Closed station cannot query');
  });

  test(`Minibus planned/ambiguous forecasts and ferry planned sailings never become live arrivals (${locale})`, () => {
    const h = harness(locale), favorites = normal(h);
    h.state.gmb.payload.eta.data.entries[0].kind = 'scheduled';
    let content = text(h.render('gmb', favorites.gmb));
    assert.ok(content.includes(h.labels.minibus.scheduled));
    assert.ok(!content.includes(h.labels.minibus.minutes(3)));
    h.state.gmb = h.read({ kind: 'ambiguous' });
    assert.ok(text(h.render('gmb', favorites.gmb)).includes(h.labels.minibus.etaAmbiguous));
    const ferry = h.render('ferry', favorites.ferry);
    for (const value of ['13:10', h.labels.ferry.homeScheduled, h.labels.ferry.departureIn(50)]) assert.ok(text(ferry).includes(value));
    assert.ok(!text(ferry).includes(h.labels.ferry.arrivals), 'Home continues to display planned sailings, not vessel-arrival API results');
    h.state.now = { ...clock, wall: at + 8 * 86400000 };
    assert.ok(text(h.render('ferry', favorites.ferry)).includes(h.labels.ferry.offlineExpired));
    h.state.table = { issue: 'network', record: undefined };
    assert.ok(text(h.render('ferry', favorites.ferry)).includes(h.labels.ferry.scheduleUpdateFailed));
  });

  test(`Long bilingual names, large fonts, grouped navigation and existing refresh registration remain usable (${locale})`, async () => {
    const h = harness(locale), favorites = normal(h);
    h.gmb.stopName[locale] = 'Long station 公共運輸交匯處 '.repeat(8);
    h.resize(320, 2.5);
    for (const mode of ['gmb', 'light_rail', 'mtr', 'tram']) {
      const tree = h.render(mode, favorites[mode]);
      const [info, forecast] = rows(tree)[0].props.children;
      assert.equal(flatten(info.props.style).flexBasis, 280);
      assert.equal(flatten(forecast.props.style).flexBasis, ['mtr', 'light_rail'].includes(mode) ? 'auto' : 220);
      assert.equal(flatten(rows(tree)[0].props.style).flexWrap, 'wrap');
      assert.equal(actions(tree)[0].props.accessibilityLabel, undefined, 'Native card grouping retains visible ETA in its spoken content');
      for (const node of nodes(tree)) {
        assert.equal(flatten(node.props.style).position, undefined);
        if (node.type === 'AppText') assert.equal(flatten(node.props.style).height, undefined);
      }
    }
    const registered = h.registrations.filter(value => typeof value === 'function');
    assert.ok(registered.length >= 4);
    await Promise.all(registered.map(refresh => refresh()));
    assert.deepEqual(new Set(h.pulls), new Set(['gmb', 'light_rail', 'mtr', 'tram']));
    assert.equal(h.calls.filter(([mode]) => mode === 'light_rail').length, 1);
  });
}

for (const locale of ['zh-HK', 'en']) {
  test(`Home bus service restrictions remain complete without expanding an ordinary ETA card (${locale})`, () => {
    const h = harness(locale);
    const before = h.render('bus', h.bus);
    const restrictions = locale === 'en'
      ? 'Temporary diversion applies. '.repeat(12) + 'This stop is suspended. Board at the replacement stop.'
      : '本路線實施臨時改道。'.repeat(12) + '此站暫停服務，請於替代站上車。';
    h.state.bus.snapshot.message = restrictions;
    const tree = h.render('bus', h.bus);
    const note = nodes(tree).find(node => node.type === 'AppText' && node.props.children === restrictions);
    assert.ok(note, 'Complete operator notice remains in the actual Home card');
    assert.equal(note.props.numberOfLines, undefined);
    assert.equal(flatten(note.props.style).height, undefined);
    assert.ok(text(tree).endsWith(restrictions));
    delete h.state.bus.snapshot.message;
    assert.equal(text(h.render('bus', h.bus)), text(before));
    assert.equal(actions(tree).length, 1);
  });
}
