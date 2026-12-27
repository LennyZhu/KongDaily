const assert = require('node:assert/strict');
const { test } = require('node:test');
const { environment, nodes, text, flatten, granted } = require('./helpers/nearby-location-harness.cjs');
const point = { latitude: 22.45, longitude: 114.00 };
const permissionDenied = { granted: false, canAskAgain: false, status: 'denied' };
const feedback = h => h.map()?.unresolvedContent;
const feedbackText = h => { const value = feedback(h); return value ? text(value.type(value.props)) : ''; };

for (const locale of ['zh-HK', 'en']) {
  test(`First facilities entry hides the placeholder and computes real map/list data only after location (${locale})`, async t => {
    const h = environment(t, { locale }); h.mount(); await h.settle();
    assert.equal(h.requests.length, 1);
    assert.equal(h.map().items.length, 0);
    assert.equal(h.map().devicePoint, undefined);
    assert.ok(feedbackText(h).includes(h.labels().location.finding));
    assert.ok(text(h.tree()).includes(h.labels().location.searching));
    h.fix(0, point); await h.settle();
    const map = h.map();
    assert.equal(map.unresolvedContent, undefined);
    assert.deepEqual(map.devicePoint, point);
    assert.equal(map.initialRegion.latitude, point.latitude);
    assert.ok(map.items.length > 0);
    const expected = h.load('facilities').indexNearbyFacilities(h.load('facilities').nearbyFacilities, 'toilets', point);
    assert.deepEqual(map.items, expected);
    h.press(h.labels().nearby.list); await h.settle();
    const list = h.nodes().find(node => node.type === 'FlatList');
    assert.deepEqual(list.props.data, expected);
    h.press(h.labels().nearby.map); await h.settle();
    assert.equal(h.requests.length, 1);
  });
}

test('Reliable memory/system fixes obey the 10-second / 50m boundary and authorization checks', async t => {
  const h = environment(t, { recent: { timestamp: Date.now(), coords: { ...point, accuracy: 50 } } });
  const service = h.load('nearby-bus-location');
  const first = await service.locateNearbyBusStops(new AbortController().signal, 'undetermined', true);
  assert.equal(first.kind, 'position'); assert.equal(h.requests.length, 0);
  const recentCalls = h.calls.recent;
  // A native fix populates the sole shared in-memory entry.
  const pending = service.locateNearbyBusStops(new AbortController().signal, true, false);
  await h.settle(); h.fix(0, point); await pending;
  const next = await service.locateNearbyBusStops(new AbortController().signal, false, true);
  assert.equal(next.kind, 'position'); assert.equal(h.calls.recent, recentCalls);
  h.permission(permissionDenied);
  const denied = await service.locateNearbyBusStops(new AbortController().signal, false, true);
  assert.equal(denied.kind, 'blocked');
  assert.equal(h.requests.length, 1, 'Revoked access cannot consume memory or start GPS');
});

test('Stale, future, low-accuracy, missing-accuracy and invalid recent coordinates are rejected', async t => {
  for (const recent of [
    { timestamp: Date.now() - 10001, coords: { ...point, accuracy: 20 } },
    { timestamp: Date.now() + 10000, coords: { ...point, accuracy: 20 } },
    { timestamp: Date.now(), coords: { ...point, accuracy: 51 } },
    { timestamp: Date.now(), coords: { ...point, accuracy: null } },
    { timestamp: Date.now(), coords: { latitude: NaN, longitude: 114, accuracy: 10 } },
  ]) {
    const h = environment(t, { recent });
    const pending = h.load('nearby-bus-location').locateNearbyBusStops(new AbortController().signal, false, true);
    await h.settle(); assert.equal(h.requests.length, 1);
    h.fix(0); assert.equal((await pending).kind, 'position');
  }
});

test('Shared callers and rapid refocus adopt one pending native request without reviving cancelled consumers', async t => {
  const h = environment(t), service = h.load('nearby-bus-location');
  const a = new AbortController(), b = new AbortController();
  const first = service.locateNearbyBusStops(a.signal, 'undetermined', true);
  const second = service.locateNearbyBusStops(b.signal, 'undetermined', true);
  await h.settle(); assert.equal(h.requests.length, 1); assert.equal(h.calls.permission, 1);
  a.abort(); assert.equal((await first).kind, 'cancelled');
  const third = service.locateNearbyBusStops(new AbortController().signal, true, false);
  await h.settle(); assert.equal(h.requests.length, 1);
  h.fix(0); assert.equal((await second).kind, 'position'); assert.equal((await third).kind, 'position');
});

test('Unknown permission prompts once; denied and disabled services do not show nearby guesses', async t => {
  const h = environment(t, { permission: { granted: false, status: 'undetermined', canAskAgain: true } });
  let answer; h.prompt(new Promise(resolve => { answer = resolve; }));
  h.mount(); await h.settle(); assert.equal(h.calls.prompt, 1);
  h.focus(false); h.focus(true); await h.settle(); assert.equal(h.calls.prompt, 1);
  answer(granted); await h.settle(); assert.equal(h.requests.length, 1);
  h.fix(0); await h.settle(); assert.ok(h.map().items.length);
  for (const options of [{ permission: permissionDenied }, { services: false }]) {
    const page = environment(t, options); page.mount(); await page.settle();
    assert.equal(page.map().items.length, 0); assert.equal(page.requests.length, 0);
    assert.ok(feedbackText(page).includes(page.labels().location.choose));
    assert.ok(feedbackText(page).includes(page.labels().location.unavailable));
  }
});

test('Three seconds changes only the hint; twelve seconds ends waiting, retry rejects late results', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1807000000000 });
  const h = environment(t); h.mount(); await h.settle();
  t.mock.timers.tick(3000); await h.settle();
  assert.equal(h.map().locating, true);
  assert.ok(feedbackText(h).includes(h.labels().location.slow));
  t.mock.timers.tick(9000); await h.settle();
  assert.equal(h.map().locating, false);
  assert.equal(feedback(h).props.issue, 'timeout');
  assert.ok(feedbackText(h).includes(h.labels().location.retry));
  feedback(h).props.onRetry(); await h.settle();
  assert.equal(h.requests.length, 2);
  h.fix(0, { latitude: 22.3, longitude: 114.15 }); await h.settle();
  assert.equal(h.map().items.length, 0, 'Timed-out native fix cannot populate UI or cache');
  h.fix(1, point); await h.settle(); assert.deepEqual(h.map().devicePoint, point);
});

test('Slow recent lookup is capped at 300ms and cannot supersede a current fix', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1807000000000 });
  let answer; const h = environment(t, { recent: new Promise(resolve => { answer = resolve; }) });
  h.mount(); await h.settle(); assert.equal(h.requests.length, 0);
  t.mock.timers.tick(300); await h.settle(); assert.equal(h.requests.length, 1);
  h.fix(0, point); await h.settle();
  answer({ timestamp: Date.now(), coords: { latitude: 22.3, longitude: 114.2, accuracy: 10 } }); await h.settle();
  assert.deepEqual(h.map().devicePoint, point);
});

test('Map/list and category changes keep one initial request; a manual landmark wins over late GPS', async t => {
  const h = environment(t); h.mount(); await h.settle();
  h.press(h.labels().nearby.categories.parks); h.press(h.labels().nearby.list); await h.settle();
  assert.equal(h.requests.length, 1);
  h.press(h.labels().nearby.map); await h.settle();
  h.press(h.labels().location.searching);
  const sheet = h.nodes().find(node => node.type === 'NearbySearchSheet');
  sheet.props.onChoose({ kind: 'landmark', landmark: 'central' }); await h.settle();
  const manual = h.map().placePin.point;
  h.fix(0, point); await h.settle();
  assert.deepEqual(h.map().placePin.point, manual); assert.equal(h.map().devicePoint, undefined);
  h.focus(false); h.focus(true); await h.settle();
  assert.deepEqual(h.map().placePin.point, manual); assert.equal(h.requests.length, 1);
});

test('Foreground invalidates authorization; approximate fixes are labelled and do not relax reliable cache limits', async t => {
  const h = environment(t); h.mount(); await h.settle(); h.fix(0); await h.settle();
  h.state('background'); h.permission(permissionDenied); h.state('active'); await h.settle();
  assert.equal(h.map().items.length, 0); assert.equal(h.map().devicePoint, undefined);
  assert.equal(feedback(h).props.issue, 'blocked');
  h.permission({ ...granted, ios: { accuracy: 'reduced' } });
  feedback(h).props.onRetry(); await h.settle(); h.fix(1, point, 100); await h.settle();
  assert.equal(h.map().deviceApproximate, true);
  assert.ok(text(h.tree()).includes(h.labels().location.approximate));
  const service = h.load('nearby-bus-location');
  const next = service.locateNearbyBusStops(new AbortController().signal, false, true); await h.settle();
  assert.equal(h.requests.length, 3, 'A reduced fix is not a verified <=50m cache hit');
  h.fix(2, point, 3000); assert.equal((await next).kind, 'imprecise');
});

test('Returning within ten seconds reuses the location and retains map state; dragging prevents an automatic camera jump', async t => {
  const h = environment(t); h.mount(); await h.settle(); h.fix(0); await h.settle();
  h.map().onMapInteraction();
  const region = { latitude: 22.31, longitude: 114.11, latitudeDelta: .02, longitudeDelta: .02 };
  h.map().onViewportChange(region);
  h.focus(false); h.focus(true); await h.settle();
  assert.equal(h.requests.length, 1);
  assert.deepEqual(h.map().initialRegion, region, 'Automatic re-entry does not steal the dragged viewport');
  h.map().onLocate(); await h.settle();
  assert.equal(h.requests.length, 2); h.fix(1); await h.settle();
  assert.equal(h.map().initialRegion.latitude, point.latitude);
});

test('Native map stays masked until the first real camera target settles; readiness is not a default-location claim', async t => {
  const h = environment(t), mapRef = { current: null };
  const initialRegion = { latitude: 22.287, longitude: 114.161, latitudeDelta: .022, longitudeDelta: .022 };
  h.mount(h.originalMap.NearbyFacilitiesMap, { initialRegion, items: [], mapRef, unresolvedContent: 'finding', emptyMessage: '', onSelect() {}, onDismiss() {} });
  const native = () => h.nodes().find(node => node.type === 'MapView');
  native().props.ref.current = { animateToRegion: (...args) => h.cameras.push(args) };
  native().props.onMapReady(); await h.settle();
  assert.equal(flatten(native().props.style).opacity, 0);
  assert.equal(native().props.accessibilityElementsHidden, true);
  const target = { ...initialRegion, ...point };
  mapRef.current.moveTo(target); h.props({ unresolvedContent: undefined }); await h.settle();
  assert.equal(flatten(native().props.style).opacity, 0, 'Unmask only after camera is at the real position');
  native().props.onRegionChangeComplete(target); await h.settle();
  assert.equal(flatten(native().props.style).opacity, undefined);
  assert.equal(h.cameras.at(-1)[1], 0, 'First reveal does not animate visibly from the placeholder');
});

test('Local development diagnostics contain timings and request counts, never precise coordinates or search input', async t => {
  const h = environment(t, { dev: true }); h.mount(); await h.settle(); h.fix(0); await h.settle();
  const stages = new Set(h.logs.map(log => log[1].stage));
  for (const stage of ['enter', 'feedback', 'permission', 'services', 'recent', 'current-start', 'current-end', 'facilities', 'camera-request']) assert.ok(stages.has(stage), stage);
  assert.equal(h.logs.filter(log => log[1].stage === 'current-start').length, 1);
  assert.ok(!/latitude|longitude|22\.45|114\.00|password|searchText/.test(JSON.stringify(h.logs)));
  const release = environment(t); release.mount(); await release.settle(); release.fix(0); await release.settle();
  assert.equal(release.logs.length, 0, 'Production does not emit diagnostics');
});

test('Repeated explicit location presses join the automatic cycle; blur/resume adopts only one native fix', async t => {
  const h = environment(t); h.mount(); await h.settle();
  h.map().onLocate(); h.map().onLocate(); await h.settle();
  assert.equal(h.requests.length, 1);
  h.focus(false); h.focus(true); await h.settle();
  assert.equal(h.requests.length, 1);
  h.fix(0); await h.settle(); assert.deepEqual(h.map().devicePoint, point);
});

test('Background authorization invalidation prevents an old native result from becoming a current position', async t => {
  const h = environment(t); h.mount(); await h.settle();
  h.state('background'); h.state('active'); await h.settle();
  assert.equal(h.requests.length, 2);
  h.fix(0, { latitude: 22.3, longitude: 114.15 }); await h.settle();
  assert.equal(h.map().items.length, 0);
  h.fix(1); await h.settle(); assert.deepEqual(h.map().devicePoint, point);
});

test('Camera alignment waiting has a bounded map-error fallback and preserves the location search action', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1807000000000 });
  const h = environment(t), mapRef = { current: null };
  const initialRegion = { latitude: 22.287, longitude: 114.161, latitudeDelta: .022, longitudeDelta: .022 };
  h.mount(h.originalMap.NearbyFacilitiesMap, { initialRegion, items: [], mapRef, unresolvedContent: 'finding', emptyMessage: '', onSelect() {}, onDismiss() {} });
  let native = h.nodes().find(node => node.type === 'MapView');
  native.props.ref.current = { animateToRegion() {} }; native.props.onMapReady(); await h.settle();
  mapRef.current.moveTo({ ...initialRegion, ...point }); h.props({ unresolvedContent: undefined });
  t.mock.timers.tick(12000); await h.settle();
  assert.ok(text(h.tree()).includes(h.labels().nearby.mapUnavailable));
  assert.ok(text(h.tree()).includes(h.labels().nearby.retryMap));
  const failedMap = h.nodes().find(node => node.type === 'MapView');
  assert.equal(flatten(failedMap.props.style).opacity, 0, 'A failed camera cannot reveal the default map');
  assert.equal(failedMap.props.accessibilityElementsHidden, true);
  const oldReady = native.props.onMapReady;
  oldReady(); await h.settle();
  assert.ok(text(h.tree()).includes(h.labels().nearby.mapUnavailable));
  assert.equal(flatten(h.nodes().find(node => node.type === 'MapView').props.style).opacity, 0);
  h.press(h.labels().nearby.retryMap); await h.settle();
  oldReady(); await h.settle();
  assert.equal(flatten(h.nodes().find(node => node.type === 'MapView').props.style).opacity, 0, 'An old map attempt cannot complete the retry');
  const retry = h.nodes().find(node => node.type === 'MapView');
  retry.props.ref.current = { animateToRegion() {} }; retry.props.onMapReady(); await h.settle();
  t.mock.timers.tick(12000); await h.settle();
  assert.ok(text(h.tree()).includes(h.labels().nearby.mapUnavailable), 'A second camera attempt must also have a deadline');
  assert.equal(flatten(h.nodes().find(node => node.type === 'MapView').props.style).opacity, 0);
  h.press(h.labels().nearby.retryMap); await h.settle();
  const finalAttempt = h.nodes().find(node => node.type === 'MapView');
  finalAttempt.props.ref.current = { animateToRegion() {} }; finalAttempt.props.onMapReady(); await h.settle();
  retry.props.onRegionChangeComplete({ ...initialRegion, ...point }); await h.settle();
  assert.equal(flatten(h.nodes().find(node => node.type === 'MapView').props.style).opacity, 0, 'An old retry cannot reveal the new attempt');
  finalAttempt.props.onRegionChangeComplete({ ...initialRegion, ...point }); await h.settle();
  assert.equal(flatten(h.nodes().find(node => node.type === 'MapView').props.style).opacity, undefined);
});

for (const locale of ['zh-HK', 'en']) test(`Location fallback uses wrapping, full text and 44pt actions (${locale})`, t => {
  const h = environment(t, { locale });
  h.mount(h.load('components/nearby-location-feedback').NearbyLocationFeedback,
    { slow: true, issue: 'blocked', onRetry() {}, onChoose() {}, onSettings() {} });
  const actions = h.nodes().filter(node => node.type === 'Pressable');
  assert.equal(actions.length, 3);
  assert.ok(actions.every(node => flatten(node.props.style({ pressed: false })).minHeight >= 44 && flatten(node.props.style({ pressed: false })).minWidth >= 44));
  assert.ok(h.nodes().some(node => flatten(node.props.style).flexWrap === 'wrap'));
  assert.ok(h.nodes().filter(node => node.type === 'AppText').every(node => node.props.numberOfLines === undefined && node.props.maxFontSizeMultiplier === undefined));
  assert.ok(text(h.tree()).includes(h.labels().location.unavailable));
});

test('Closing an interrupted location search restarts a bounded cycle, not an idle infinite spinner', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1807000000000 });
  const h = environment(t); h.mount(); await h.settle();
  h.press(h.labels().location.searching);
  assert.equal(h.map().locating, false);
  assert.ok(feedbackText(h).includes(h.labels().location.retry));
  const sheet = h.nodes().find(node => node.type === 'NearbySearchSheet'); sheet.props.onClose(); await h.settle();
  assert.equal(h.map().locating, true); assert.equal(h.requests.length, 1);
  t.mock.timers.tick(12000); await h.settle();
  assert.equal(h.map().locating, false); assert.equal(feedback(h).props.issue, 'timeout');
  assert.ok(feedbackText(h).includes(h.labels().location.retry));
});

test('Malformed native positions are rejected without retaining a pending flight', async t => {
  const h = environment(t), service = h.load('nearby-bus-location');
  for (const value of [undefined, { timestamp: Date.now(), coords: null }, { timestamp: Date.now(), coords: { ...point, accuracy: null } }]) {
    const pending = service.locateNearbyBusStops(new AbortController().signal, false, false); await h.settle();
    h.requests.at(-1).resolve(value); const result = await pending;
    assert.ok(['unavailable', 'imprecise'].includes(result.kind));
  }
  assert.equal(h.requests.length, 3);
});

test('A hanging authorization check has a deadline and cannot start GPS when it eventually resolves', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1807000000000 });
  const h = environment(t); let answer;
  h.native.getForegroundPermissionsAsync = () => new Promise(resolve => { answer = resolve; });
  const pending = h.load('nearby-bus-location').locateNearbyBusStops(new AbortController().signal, false, true);
  await h.settle(); t.mock.timers.tick(12000); await h.settle();
  assert.equal((await pending).kind, 'timeout');
  answer(granted); await h.settle(); assert.equal(h.requests.length, 0);
});

for (const locale of ['zh-HK', 'en']) {
  test(`Clearing a facilities search recenters once and preserves the area if GPS fails (${locale})`, async t => {
    const h = environment(t, { locale }); h.mount(); await h.settle();
    h.fix(0, point); await h.settle();
    const { nearby, nearbyBus } = h.labels();
    const sheet = () => h.nodes().find(n => n.type === 'NearbySearchSheet')?.props;
    h.press(nearbyBus.currentLocation);
    sheet().onChoose({ kind: 'landmark', landmark: 'central' }); await h.settle();
    const name = nearbyBus.landmarks.central;
    assert.equal(h.map().placePin.name, name);
    const { items } = h.map();
    h.map().mapRef.current = { moveTo: region => h.cameras.push(region) };
    h.press(name);
    assert.equal(sheet().initialValue, name);
    sheet().onClose(); await h.settle();
    assert.equal(h.map().placePin.name, name);
    h.press(nearby.placeSearch.clear); await h.settle();
    assert.equal(sheet(), undefined);
    assert.equal(h.map().placePin, undefined);
    assert.deepEqual(h.map().items, items);
    assert.equal(h.cameras.length, 0);
    assert.equal(h.requests.length, 2);
    const fresh = { latitude: 22.39, longitude: 114.12 };
    h.fix(1, fresh); await h.settle();
    assert.deepEqual(h.map().devicePoint, fresh);
    assert.equal(h.cameras.length, 1);
    assert.equal(h.cameras[0].latitude, fresh.latitude);
    assert.equal(h.cameras[0].longitude, fresh.longitude);
    assert.deepEqual(h.map().items, h.load('facilities').indexNearbyFacilities(h.load('facilities').nearbyFacilities, 'toilets', fresh));
    h.press(nearbyBus.currentLocation);
    assert.equal(sheet().initialValue, '');
    sheet().onChoose({ kind: 'landmark', landmark: 'central' }); await h.settle();
    h.press(name);
    const moves = h.cameras.length;
    h.services(false);
    sheet().onClose(true); await h.settle();
    assert.equal(h.map().placePin, undefined);
    assert.equal(h.cameras.length, moves);
    assert.deepEqual(h.map().items, items);
    assert.ok(text(h.tree()).includes(nearby.searchPlaces));
    assert.ok(h.nodes().some(n => n.props.accessibilityRole === 'alert'));
    assert.equal(h.requests.length, 2);
  });
}

test('Facilities editor accepts backspace, clear and replacement without re-querying on open', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('[]'));
  const h = environment(t);
  let clears = 0;
  h.mount(h.load('components/nearby-search-sheet').NearbySearchSheet, {
    initialValue: 'Central', onChoose() {}, onClose(cleared) { if (cleared) clears++; }, onEdit() {}, onLocate() {}, locating: false,
  });
  const input = () => h.nodes().find(n => n.type === 'TextInput').props;
  await h.settle(); t.mock.timers.tick(1000); await h.settle();
  assert.equal(input().value, 'Central');
  input().onChangeText('Centra'); await h.settle();
  assert.equal(input().value, 'Centra');
  h.press(h.labels().nearby.placeSearch.clear); await h.settle();
  assert.equal(input().value, '');
  input().onChangeText('中環'); await h.settle();
  assert.equal(input().value, '中環');
  input().onChangeText(''); await h.settle(); t.mock.timers.tick(1000); await h.settle();
  assert.equal(input().value, '');
  assert.equal(clears, 0);
  h.nodes().find(n => n.type === 'Modal').props.onRequestClose();
  assert.equal(clears, 1);
  assert.equal(fetch.mock.callCount(), 0);
});
