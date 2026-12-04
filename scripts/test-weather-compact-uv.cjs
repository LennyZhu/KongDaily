const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const hk = (time) => Date.parse(time + '+08:00');
const observation = hk('2026-12-04T13:15:00');
const temperatureTime = hk('2026-12-04T13:10:00');
function harness() {
  let now = hk('2026-12-04T13:20:00'), locale = 'zh-HK', fontScale = 1;
  let fromReport = true, value = 3, uvFailure, weatherFailure;
  let fallback, weatherRefreshes = 0, uvCalls = 0;
  let hooks = [], cursor = 0;
  let focusEffects = [];
  const refreshes = [], pushes = [], links = [];
  const native = Object.fromEntries(['View', 'Pressable', 'ActivityIndicator'].map((name) => [name, name]));
  Object.assign(native, { StyleSheet: { create: (styles) => styles, hairlineWidth: 1 },
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale, scale: 3 }),
    Linking: { async openURL(url) { links.push(url); } }, Alert: { alert() {} },
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
  });
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial;
      return [hooks[i], (next) => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; }];
    },
    useRef(current) { return hooks[cursor++] ??= { current }; },
    useCallback: (fn) => fn,
    useEffect() {},
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  };
  const feed = {
    subscribe: () => () => {},
    getState: () => ({ hydrated: true, entries: { en: { failure: uvFailure,
      snapshot: fallback && { report: fallback, fetchedAt: now } }, 'zh-HK': {} } }),
    nextManualCheck: () => 0, nextCheck: () => now + 15 * 60_000,
    async refresh(language, allowed, manual = false) { if (allowed()) refreshes.push({ language, manual }); },
  };
  const stubs = {
    react, 'react-native': native, 'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    'expo-router': { useRouter: () => ({ push: (href) => pushes.push(href) }), useFocusEffect: (fn) => focusEffects.push(fn) },
    '@/components/ui': { AppText: 'AppText', Icon: 'Icon', Screen: 'Screen' },
    '@/components/weather-warning-ui': { WeatherWarningLink: 'WeatherWarningLink' },
    '@/language': { useLanguage: () => ({ copy: load('i18n').messages[locale], locale }) },
    '@/weather-data': { uvFeed: feed },
  };
  const modules = new Map();
  function load(name) {
    if (modules.has(name)) return modules.get(name).exports;
    const base = join(__dirname, '../src', name + '.ts');
    const file = existsSync(base) ? base : base + 'x';
    const mod = { exports: {} }; modules.set(name, mod);
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } });
    new Function('module', 'exports', 'require', 'Date', 'setTimeout', 'clearTimeout', outputText)(mod, mod.exports, (id) => {
      if (Object.hasOwn(stubs, id)) return stubs[id];
      if (id.startsWith('@/')) return load(id.slice(2));
      return id.startsWith('.') ? require(resolve(dirname(file), id)) : require(id);
    }, class extends Date { static now() { return now; } }, () => 1, () => {});
    return mod.exports;
  }
  const { useUv } = load('weather-hooks');
  const { parseWeatherReport } = load('weather');
  stubs['@/weather-hooks'] = {
    useWeather: () => {
      const report = parseWeatherReport({ updateTime: new Date(now).toISOString(),
        temperature: { recordTime: new Date(temperatureTime).toISOString(), data: [{ place: '香港天文台', value: 24, unit: 'C' }] },
        humidity: { recordTime: new Date(temperatureTime).toISOString(), data: [{ place: '香港天文台', value: 70, unit: 'percent' }] },
        icon: [50], uvindex: fromReport ? { recordTime: new Date(observation).toISOString(),
          recordDesc: '過去一小時平均', data: [{ place: "King's Park", value, desc: 'ignored source spelling' }] } : '',
      });
      return { raw: report, report, now, receivedAt: now, stale: false, failure: weatherFailure,
        loading: false, refreshing: false, canRefresh: true, languageFallback: false, refresh: () => { weatherRefreshes++; } };
    },
    useUv: (weather) => { uvCalls++; return useUv(weather); },
    useForecast: () => ({ days: [], now, loading: false, refresh() {} }),
  };
  const WeatherScreen = load('app/weather').default;
  function expand(node) {
    if (Array.isArray(node)) return node.map(expand);
    if (!node?.props) return node;
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return { ...node, props: { ...node.props, children: expand(node.props.children) } };
  }
  return {
    render() { cursor = 0; focusEffects = []; uvCalls = 0; return expand(WeatherScreen()); },
    focus() { const cleanups = focusEffects.map((fn) => fn()); return () => cleanups.forEach((fn) => fn?.()); },
    load, refreshes, pushes, links,
    weatherRefreshes: () => weatherRefreshes, uvCalls: () => uvCalls,
    labels: () => load('i18n').messages[locale].weather,
    at(time) { now = hk(time); }, locale(language) { locale = language; }, scale(scale) { fontScale = scale; },
    report(enabled) { fromReport = enabled; }, value(next) { value = next; },
    fallback(reading) { fallback = reading; }, failure(kind, weatherKind) { uvFailure = kind; weatherFailure = weatherKind; },
  };
}

function nodes(value) {
  if (Array.isArray(value)) return value.flatMap(nodes);
  return value?.props ? [value, ...nodes(value.props.children)] : [];
}
function text(value) {
  if (Array.isArray(value)) return value.map(text).join('');
  return value?.props ? text(value.props.children) : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}
const metric = (tree, label) => nodes(tree).find(({ type, props }) => type === 'View'
  && Array.isArray(props.children) && props.children[0]?.type === 'AppText' && props.children[0].props.children === label);
const metricValue = (tree, label) => text(metric(tree, label).props.children[1]);
const texts = (tree) => nodes(tree).filter(({ type }) => type === 'AppText').map(text);

test('UV returns to the top three metrics with inline bilingual levels and one distinct real observation time', () => {
  const h = harness();
  for (const language of ['zh-HK', 'en']) {
    h.locale(language); const tree = h.render(), labels = h.labels();
    const card = nodes(tree).find(({ type }) => type === 'LinearGradient');
    const metrics = nodes(card).filter(({ type, props }) => type === 'View'
      && Array.isArray(props.children) && [labels.humidity, labels.uv, labels.temperatureTime].includes(props.children[0]?.props?.children));
    assert.deepEqual(metrics.map(({ props }) => props.children[0].props.children), [labels.humidity, labels.uv, labels.temperatureTime]);
    assert.equal(metricValue(card, labels.humidity), '70%');
    assert.equal(metricValue(card, labels.uv), language === 'en' ? '3 Moderate' : '3 中等');
    const full = h.load('weather').formatWeatherTime(observation, language, true);
    const temp = h.load('weather').formatWeatherTime(temperatureTime, language);
    assert.equal(metricValue(card, labels.temperatureTime), temp);
    assert.equal(texts(card).filter((line) => line.includes(full)).length, 1);
    assert.ok(texts(card).some((line) => line === labels.uvAt("King's Park") + ' · ' + full));
    assert.ok(!texts(tree).some((line) => /過去一小時|past hour/i.test(line)));
    assert.equal(metric(card, labels.uv).props.accessible, true);
    assert.ok(metric(card, labels.uv).props.accessibilityLabel.includes(language === 'en' ? '3 Moderate' : '3 中等'));
    assert.equal(h.uvCalls(), 1);
  }
});

test('A genuine quarter-hour zero remains 0 Low, without inventing a source station or a second UV card', () => {
  const h = harness(); h.report(false);
  h.fallback(h.load('weather-uv').parseUvCsv('Date time,past 15-minute mean UV Index\n202612041315,0.0'));
  for (const language of ['zh-HK', 'en']) {
    h.locale(language); const tree = h.render(), labels = h.labels();
    assert.equal(metricValue(tree, labels.uv), language === 'en' ? '0 Low' : '0 低');
    assert.ok(!texts(tree).some((line) => line.includes("King's Park")));
    assert.equal(nodes(tree).filter(({ props }) => props.accessibilityRole === 'header' && text(props.children) === labels.uv).length, 0);
    for (const advice of [labels.uvDetail.low, labels.uvDetail.protection, labels.uvDetail.extraProtection]) assert.ok(!texts(tree).includes(advice));
    assert.ok(!nodes(tree).some(({ props }) => props.style?.width === 5 && props.style?.height === 20), 'No standalone level bar');
    assert.equal(nodes(tree).filter(({ type }) => type === 'LinearGradient').length, 1);
  }
});

test('Night, stale, cross-day, missing timestamp and absent values show a dash and an accurate VoiceOver label', () => {
  const cases = [
    ['2026-12-04T23:00:00', { value: 3, observedAt: observation }],
    ['2026-12-04T18:01:00', { value: 0, observedAt: hk('2026-12-04T18:00:00') }],
    ['2026-12-05T07:00:00', { value: 3, observedAt: observation }],
    ['2026-12-04T13:35:00', { value: 3, observedAt: observation }],
    ['2026-12-04T13:20:00', { value: 0 }],
    ['2026-12-04T13:20:00', { observedAt: observation }],
  ];
  for (const [time, reading] of cases) for (const language of ['zh-HK', 'en']) {
    const h = harness(); h.locale(language); h.at(time); h.report(false); h.fallback({ ...reading, source: 'quarterHour' });
    const tree = h.render(), labels = h.labels();
    assert.equal(metricValue(tree, labels.uv), '—');
    assert.equal(metric(tree, labels.uv).props.accessibilityLabel, `${labels.uv} · ${labels.uvDetail.noObservation}`);
    assert.equal(metricValue(tree, labels.humidity), '70%');
    assert.notEqual(metricValue(tree, labels.temperatureTime), '—');
    assert.ok(!texts(tree).some((line) => line.startsWith(labels.uv + ' · ' + labels.observed(''))));
  }
});

test('A new valid next-day observation replaces the dash through the existing shared UV hook', () => {
  const h = harness(); h.report(false); h.at('2026-12-04T23:00:00');
  h.fallback({ value: 3, observedAt: observation, source: 'quarterHour' });
  assert.equal(metricValue(h.render(), h.labels().uv), '—');
  h.at('2026-12-05T07:20:00');
  h.fallback(h.load('weather-uv').parseUvCsv('Date time,past 15-minute mean UV Index\n202612050715,1.2'));
  const tree = h.render();
  assert.equal(metricValue(tree, h.labels().uv), '1.2 低');
  assert.ok(texts(tree).some((line) => line.includes(h.load('weather').formatWeatherTime(hk('2026-12-05T07:15:00'), 'zh-HK', true))));
  assert.equal(h.uvCalls(), 1);
});

test('UV network failures retain only fresh cached values, then degrade to a dash without impairing other metrics', () => {
  const h = harness(); h.report(false); h.fallback({ value: 3, observedAt: observation, source: 'quarterHour' }); h.failure('network');
  let tree = h.render();
  assert.equal(metricValue(tree, h.labels().uv), '3 中等');
  assert.ok(nodes(tree).some(({ props }) => props.accessibilityRole === 'alert' && text(props.children).includes(h.labels().uv)));
  h.at('2026-12-04T13:35:00'); tree = h.render();
  assert.equal(metricValue(tree, h.labels().uv), '—');
  assert.equal(metricValue(tree, h.labels().humidity), '70%');
  h.failure('network', 'network'); tree = h.render();
  assert.equal(nodes(tree).filter(({ props }) => props.accessibilityRole === 'alert' && text(props.children).includes(h.labels().issues.network)).length, 1);
});

test('Only one shared UV consumer is mounted; report UV skips fallback and the existing refresh remains shared', async () => {
  const h = harness(); h.render();
  const stop = h.focus(); await Promise.resolve();
  assert.equal(h.uvCalls(), 1); assert.equal(h.refreshes.length, 0, 'Valid timestamped report needs no CSV request');
  stop();
  h.report(false); h.fallback({ value: 3, observedAt: observation, source: 'quarterHour' });
  const tree = h.render(), cleanup = h.focus(); await Promise.resolve();
  assert.equal(h.refreshes.length, 1);
  nodes(tree).find(({ type, props }) => type === 'Pressable' && props.accessibilityLabel === h.labels().refresh).props.onPress();
  await Promise.resolve();
  assert.equal(h.weatherRefreshes(), 1); assert.equal(h.refreshes.length, 2);
  assert.deepEqual(h.refreshes[1], { language: 'en', manual: true });
  cleanup();
});

test('Compact metrics permit natural large-type wrapping; regional, rainfall, forecast, warnings and sources remain', () => {
  const h = harness(); h.scale(2.5); h.locale('en');
  const tree = h.render(), labels = h.labels();
  const uv = metric(tree, labels.uv);
  assert.equal(uv.props.style[1].flexBasis, 220);
  assert.equal(uv.props.style[0].maxWidth, '100%');
  assert.equal(uv.props.style[0].height, undefined);
  for (const node of nodes(uv).filter(({ type }) => type === 'AppText')) assert.equal(node.props.numberOfLines, undefined);
  assert.ok(nodes(tree).some(({ props }) => props.style?.flexWrap === 'wrap'));
  for (const title of [labels.temperatures, labels.rainfall, labels.forecastDetail.previewTitle]) assert.ok(texts(tree).includes(title));
  assert.ok(nodes(tree).some(({ type }) => type === 'WeatherWarningLink'));
  const press = (label) => nodes(tree).find(({ type, props }) => type === 'Pressable' && text(props.children).includes(label)).props.onPress();
  press(labels.regional.open); press(labels.forecastDetail.open);
  assert.deepEqual(h.pushes, ['/weather/regional', '/weather/forecast']);
  press(labels.uvDetail.source);
  assert.equal(h.links[0], h.load('weather-uv').uvDatasetUrl('en'));
});
