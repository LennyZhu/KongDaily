'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const fixture = name => readFileSync(join(__dirname, 'fixtures/hko', name), 'utf8');
const hk = iso => Date.parse(iso + '+08:00');
const uvHeader = 'Date time,past 15-minute mean UV Index';
function harness(initial = hk('2026-12-02T09:00:00'), { deadlineMs, mocks = {} } = {}) {
  let now = initial;
  const modules = new Map(), requests = [], rows = new Map(), watchers = new Set();
  const appState = {
    currentState: 'active',
    addEventListener(_, fn) {
      watchers.add(fn);
      return { remove: () => watchers.delete(fn) };
    },
  };
  let serve = async () => new Response(uvHeader + '\n202612020900,0.0');
  const request = (url, options) => {
    requests.push({ url, ...options });
    return serve(url, options);
  };
  const db = {
    async getAllAsync(_, api) { return [...rows.values()].filter(row => row.api === api); },
    async runAsync(_, api, language, update_time, fetched_at, payload) {
      rows.set(api + ':' + language, { api, language, update_time, fetched_at, payload });
    },
  };
  function load(name) {
    if (modules.has(name)) return modules.get(name);
    const output = {};
    modules.set(name, output);
    const code = ts.transpileModule(readFileSync(join(__dirname, '../src', name + '.ts'), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    new Function('exports', 'require', 'fetch', 'Date', 'setTimeout', code)(output, id => {
      if (Object.hasOwn(mocks, id)) return mocks[id];
      if (id === 'react-native') return { AppState: appState };
      if (id === '@/database') return { getDatabase: async () => db };
      assert.ok(id.startsWith('@/'));
      return load(id.slice(2));
    }, request, class extends Date { static now() { return now; } },
    (fn, ms) => setTimeout(fn, deadlineMs ?? ms));
    return output;
  }
  return {
    load, rows, requests, setNow: value => { now = value; },
    respond: handler => { serve = handler; },
    setActivity: value => { appState.currentState = value; for (const watcher of watchers) watcher(value); },
    reload: () => modules.clear(),
  };
}

test('HKO UV schema distinguishes zero, genuine absence, malformed data and observation time', () => {
  const {load} = harness();
  const uv = load('weather-uv');
  const actual = uv.parseUvCsv(fixture('uv-202612021800.csv'));
  assert.equal(actual.value, 0);
  assert.equal(actual.observedAt, hk('2026-12-02T18:00:00'));
  assert.equal(actual.publishedAt, undefined);
  for (const token of ['N/A', '', ' ']) assert.equal(uv.parseUvCsv(uvHeader + '\n202612020900,' + token).value, undefined);
  for (const token of ['-1', 'null', 'Infinity', '1junk']) assert.equal(uv.parseUvCsv(uvHeader + '\n202612020900,' + token), undefined);
  for (const bad of ['202602300900', '202612012400', '202612010659']) assert.equal(uv.parseUvCsv(uvHeader + '\n' + bad + ',1'), undefined);
  const weather = load('weather');
  const base = { updateTime: '2026-12-02T09:05:00+08:00', temperature: { recordTime: '2026-12-02T09:00:00+08:00', data: [{place:'King\'s Park',value:20,unit:'C'}] } };
  const report = value => weather.parseWeatherReport({ ...base, uvindex: { data: [{ value, place:'King\'s Park' }], recordTime:'2026-12-02T09:00:00+08:00' } });
  for (const value of ['', null, [], false, -1]) assert.equal(report(value).uv, undefined);
  assert.deepEqual(uv.reportUv(report('0.5')), { value:0.5, observedAt:hk('2026-12-02T09:00:00'),
    publishedAt:hk('2026-12-02T09:05:00'), place:'King\'s Park', source:'report' });
  assert.equal(uv.reportUv(weather.parseWeatherReport({...base,uvindex:{ data:[{place:'King\'s Park',value:0}] }})), undefined);
});

test('HKO UV rounding, bilingual levels and freshness use Hong Kong publication boundaries', () => {
  const { load } = harness();
  const uv = load('weather-uv');
  const { messages } = load('i18n');
  const cases = [[0,'low'],[2.49,'low'],[2.5,'moderate'],[5.49,'moderate'],[5.5,'high'],[7.5,'veryHigh'],[10.5,'extreme']];
  for (const [value, level] of cases) {
    assert.equal(uv.uvLevel(value),level);
    for (const locale of ['zh-HK','en']) assert.ok(messages[locale].weather.uvDetail.levels[level]);
  }
  const last = uv.parseUvCsv(fixture('uv-202612021800.csv'));
  assert.equal(uv.currentUv(last, hk('2026-12-02T18:00:30')), true);
  assert.equal(uv.currentUv(last, hk('2026-12-02T18:01:00')), false);
  assert.equal(uv.currentUv(last, hk('2026-12-03T07:00:00')), false);
  const morning = { value: 1.2, observedAt: hk('2026-12-03T07:15:00') };
  assert.equal(uv.currentUv(morning, hk('2026-12-03T07:14:59')), false);
  assert.equal(uv.currentUv(morning, hk('2026-12-03T07:20:00')), true);
  assert.equal(uv.currentUv(morning, hk('2026-12-03T07:35:00')), false);
});

test('quarter-hour UV shares one request, skips night, restores cache and recovers after errors', async () => {
  const h = harness();
  const { uvFeed } = h.load('weather-data');
  await Promise.all([uvFeed.refresh('en', () => true), uvFeed.refresh('en', () => true)]);
  assert.equal(h.requests.length, 1);
  assert.equal(uvFeed.getState().entries.en.snapshot.report.value, 0);
  h.setNow(hk('2026-12-02T09:01:00'));
  await uvFeed.refresh('en', () => true, true);
  assert.equal(h.requests.length, 1);
  h.setNow(hk('2026-12-02T09:15:00'));
  h.respond(async () => { throw Error('offline'); });
  await uvFeed.refresh('en', () => true);
  assert.equal(uvFeed.getState().entries.en.failure, 'network');
  assert.equal(uvFeed.getState().entries.en.snapshot.report.value, 0);
  h.setNow(hk('2026-12-02T09:30:00'));
  h.respond(async () => new Response(uvHeader + '\n202612020930,2.4'));
  await uvFeed.refresh('en', () => true);
  assert.equal(uvFeed.getState().entries.en.failure, undefined);
  h.setNow(hk('2026-12-02T23:00:00'));
  h.reload();
  const restored = h.load('weather-data').uvFeed;
  await restored.refresh('en', () => true, true);
  assert.equal(restored.getState().entries.en.snapshot.report.value, 2.4);
  assert.equal(restored.nextCheck('en'), hk('2026-12-03T07:00:00'));
  assert.equal(h.requests.length, 3);
});

test('official bilingual station snapshots retain exact identity, precision and unavailable readings', () => {
  const { load } = harness();
  const regional = load('weather-regional');
  const report = regional.parseRegionalTemperatures(fixture('temperature-202612022300-en.csv'));
  const chinese = fixture('temperature-202612022300-tc.csv').trim().split(/\r?\n/).slice(1);
  assert.equal(report.readings.length, 39);
  assert.equal(report.observedAt, hk('2026-12-02T23:00:00'));
  report.readings.forEach((reading, index) => {
    const [, station, value] = chinese[index].split(',');
    assert.equal(reading.name['zh-HK'], station);
    assert.equal(reading.value, value === 'N/A' ? undefined : Number(value));
  });
  const hko = report.readings.find(row => row.name.en === 'HK Observatory');
  assert.equal(regional.formatRegionalTemperature(hko.value, hko.precision), '24.0°C');
  assert.equal(report.readings.find(row => row.name.en === 'The Peak').value, undefined);
  const rows = regional.regionalTemperatureRows(report, 'outlyingIslands', 'en', report.observedAt);
  assert.ok(rows.some(row => row.name.en === 'Waglan Island'));
  assert.ok(rows.every((row, i) => i === 0 || rows[i-1].name.en.localeCompare(row.name.en) < 0));
  assert.ok(regional.regionalTemperatureRows(report, 'all', 'zh-HK', report.observedAt)
    .some(row => row.name.en === "Tate's Cairn" && row.area === undefined));
});

test('regional parser keeps unknown stations, handles zero and negatives, and isolates invalid or stale rows', () => {
  const { load } = harness();
  const regional = load('weather-regional');
  const header = fixture('temperature-202612022300-en.csv').split(/\r?\n/)[0];
  const report = regional.parseRegionalTemperatures([
    header, '202612022250,HK Park,20.9', '202612022300,HK Park,0',
    '202612022300,Tai Mo Shan,-1.5', '202612022300,"New station, harbour",5.2',
    '202612022300,Kowloon City,broken', '202612022200,Kau Sai Chau,19.8',
    '202602300800,Waglan Island,19.5',
  ].join('\n'));
  const rows = regional.regionalTemperatureRows(report, 'all', 'en', hk('2026-12-02T23:02:00'));
  assert.equal(rows.length, 5);
  assert.equal(rows.find(row => row.name.en === 'HK Park').value, 0);
  const mountain = rows.find(row => row.name.en === 'Tai Mo Shan');
  assert.equal(regional.formatRegionalTemperature(mountain.value, mountain.precision), '-1.5°C');
  assert.equal(regional.formatRegionalTemperature(0), '0°C');
  assert.equal(rows.find(row => row.name.en === 'Kowloon City').value, undefined);
  assert.equal(rows.find(row => row.name.en === 'Kau Sai Chau').stale, true);
  assert.equal(rows.find(row => row.name.en === 'New station, harbour').area, undefined);
  assert.equal(regional.regionalTemperatureRows(report, 'all', 'en', hk('2026-12-03T05:00:00'))
    .every(row => row.value === undefined && row.stale), true);
});

test('regional feed coalesces, throttles manual refresh, cancels on background and preserves the SQLite cache', async () => {
  const h = harness(hk('2026-12-02T23:02:00'));
  const data = h.load('weather-data');
  const feed = data.regionalTemperatureFeed;
  const sample = fixture('temperature-202612022300-en.csv');
  h.respond(async () => new Response(sample));
  await Promise.all([feed.refresh('en', () => true), feed.refresh('en', () => true)]);
  assert.equal(h.requests.length, 1);
  assert.equal(feed.getState().entries.en.snapshot.report.readings.length, 39);
  h.setNow(hk('2026-12-02T23:11:59'));
  await feed.refresh('en', () => true, true);
  assert.equal(h.requests.length, 1);
  h.setNow(hk('2026-12-02T23:12:00'));
  h.respond((_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(Error('aborted')), { once: true });
  }));
  await feed.refresh('en', () => false);
  assert.equal(h.requests.length, 1);
  const pending = feed.refresh('en', () => true);
  await Promise.resolve();
  assert.equal(h.requests.length, 2);
  h.setActivity('background');
  await pending;
  assert.equal(h.requests[1].signal.aborted, true);
  assert.equal(feed.getState().entries.en.failure, undefined);
  await feed.refresh('en', () => true);
  assert.equal(h.requests.length, 2);
  h.setActivity('active');
  h.respond(async () => new Response(sample.replaceAll('202612022300', '202612022310')));
  await feed.refresh('en', () => true);
  assert.equal(h.requests.length, 3);
  h.reload();
  const restored = h.load('weather-data').regionalTemperatureFeed;
  await restored.refresh('en', () => true);
  assert.equal(h.requests.length, 3);
  assert.equal(restored.getState().entries.en.snapshot.report.observedAt, hk('2026-12-02T23:10:00'));
});

test('weather request deadline covers a hanging CSV body and preserves separate weather and warning feeds', async () => {
  const h = harness(hk('2026-12-02T23:02:00'), { deadlineMs: 15 });
  const data = h.load('weather-data');
  const updateTime = '2026-12-02T23:00:00+08:00';
  const report = { updateTime, temperature: { recordTime: updateTime, data: [
    { place: "King's Park", value: 25, unit: 'C' }, { place: 'Hong Kong Observatory', value: 24, unit: 'C' },
  ] } };
  const warnings = { WFIRE: { name:'Fire Danger Warning', code:'WFIREY', actionCode:'ISSUE', issueTime:updateTime, updateTime } };
  h.respond(async url => url.endsWith('.csv') ? { ok: true, text: () => new Promise(() => {}) }
    : Response.json(url.includes('warnsum') ? warnings : report));
  await Promise.all([data.observationFeed.refresh('en', () => true), data.warningSummaryFeed.refresh('en', () => true),
    data.regionalTemperatureFeed.refresh('en', () => true)]);
  assert.equal(data.regionalTemperatureFeed.getState().entries.en.failure, 'timeout');
  assert.equal(h.requests.find(request => request.url.endsWith('.csv')).signal.aborted, true);
  const observation = data.observationFeed.getState().entries.en.snapshot.report;
  assert.equal(h.load('weather').primaryWeather(observation).temperature.place, 'Hong Kong Observatory');
  assert.equal(data.warningSummaryFeed.getState().entries.en.snapshot.report.warnings[0].code, 'WFIREY');
  assert.equal(h.rows.size, 2);
});

test('weather detail uses a valid timestamped rhrread UV observation without a supplemental fetch', async () => {
  let focusedEffect;
  const now = hk('2026-12-02T09:00:00');
  const h = harness(now, { mocks: {
    'expo-router': { useFocusEffect: fn => { focusedEffect = fn; } },
    react: {
      useCallback: fn => fn,
      useEffect: () => {},
      useRef: value => ({ current: value }),
      useState: value => [typeof value === 'function' ? value() : value, () => {}],
      useSyncExternalStore: (_, getState) => getState(),
    },
  } });
  const { useUv } = h.load('weather-hooks');
  const raw = { uv: { readings: [{ place: "King's Park", value: 0 }], recordTime: now }, updateTime: now };
  const uv = useUv({ raw, receivedAt: now, loading: false });
  const unsubscribe = focusedEffect();
  await Promise.resolve();
  assert.equal(uv.reading.value, 0);
  assert.equal(uv.reading.source, 'report');
  assert.equal(h.requests.length, 0);
  unsubscribe();
});
