const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const ts = require('typescript');
const { Fragment } = require('react');
const hk = text => Date.parse(text + '+08:00');
const at = hk('2026-11-30T12:20:00');
const clock = { wall: at, monotonic: 1000 };
const flatten = style => Object.assign({}, ...(Array.isArray(style) ? style.flat(Infinity) : [style]).filter(Boolean));
function text(node) {
  if (Array.isArray(node)) return node.map(text).join('');
  return node?.props ? text(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  return node?.props ? [node, ...nodes(node.props.children)] : [];
}
function harness(locale = 'zh-HK') {
  const calls = [], pushes = [], pulls = [], registrations = [];
  let fontScale = 1, width = 390;
  const state = { mtr: undefined, lightRail: undefined, gmb: undefined, tram: undefined, closed: false, etaEnabled: true, now: clock, bus: undefined };
  const stubs = {
    react: { useState: init => [typeof init === 'function' ? init() : init, () => {}], useEffect() {}, useCallback: fn => fn },
    'react-native': { View: 'View', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
      StyleSheet: { create: value => value, flatten, hairlineWidth: 0.5 },
      useWindowDimensions: () => ({ width, height: 844, fontScale, scale: 3 }) },
    'expo-router': { useRouter: () => ({ push: href => pushes.push(href) }) },
    '@/components/ui': { AppText: 'AppText', Icon: 'Icon' },
    '@/database': { getDatabase() { throw Error('Presentation must not write to SQLite'); } },
    '@/language': { useLanguage: () => ({ locale, copy: load('i18n').messages[locale] }) },
    '@/home-eta-refresh': { useHomeEtaRegistration(register, refresh) { registrations.push(register); register?.(refresh); } },
    '@/mtr-next-train-hooks': { useMtrNextTrains: (line, station, auto) => { calls.push(['mtr', line, station, auto]); return { reading: state.mtr, now: state.now, busy: !state.mtr, refresh: async () => pulls.push('mtr') }; } },
    '@/light-rail-next-train-hooks': { useLightRailNextTrains: (station, auto) => { calls.push(['light_rail', station, auto]); return { reading: state.lightRail, now: state.now, busy: !state.lightRail, refresh: async () => pulls.push('light_rail') }; } },
    '@/next-train-hooks': { useNextTrainReading: (id, _read, _clock, auto) => { calls.push(['gmb', id, auto]); return { reading: state.gmb, now: state.now, busy: !state.gmb, refresh: async () => pulls.push('gmb') }; } },
    '@/home-gmb-eta': { readPinnedGmbEta() { throw Error('Rendering must not download ETA'); } },
    '@/bus-eta-hooks': { useBusEta: (target, locale, enabled) => { calls.push(['bus', target, locale, enabled]); return { ...state.bus, now: state.now.wall, refresh: async () => pulls.push('bus') }; } },
    '@/tram-feature': { get tramEtaEnabled() { return state.etaEnabled; }, tramFeatureEnabled: true },
    '@/tram-eta-hooks': { useTramEta: target => { calls.push(['tram', target]); return { result: state.tram, refresh: async () => pulls.push('tram') }; } },
    '@/home-ferry-clock': { useHomeFerryClock: () => state.now.wall },
    '@/hkkf-timetable-hooks': {
      useHkkfTimetable(route, direction, manual) {
        calls.push(['table',route,direction,manual]);
        return { now: state.now, ...stubs['@/hkkf-timetable-hooks'].useHkkfTimetableRecord(route,direction) };
      },
      useHkkfTimetableRecord: (route, direction) => { calls.push(['ferry', route, direction]); return state.table ?? { record: { table: snapshot.timetables[`hkkf:route:${route}:${direction}`], validatedAt: at } }; } },
    '@/hkkf-timetable-cache': { hkkfTimetables: { refresh() { throw Error('Rendering must not refresh a timetable'); } } },
  };
  const loaded = new Map();
  const root = resolve(__dirname, '../..');
  const snapshot = JSON.parse(readFileSync(join(root, 'assets/data/hkkf-preview.json')));
  function load(name) {
    if (loaded.has(name)) return loaded.get(name).exports;
    const path = join(root, 'src', name + '.ts');
    const file = existsSync(path) ? path : path + 'x';
    const mod = { exports: {} }; loaded.set(name, mod);
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } });
    new Function('module', 'exports', 'require', outputText)(mod, mod.exports, id => {
      if (Object.hasOwn(stubs, id)) return stubs[id];
      if (id.startsWith('@/')) return load(id.slice(2));
      return id.startsWith('.') ? require(resolve(dirname(file), id)) : require(id);
    });
    return mod.exports;
  }
  const original = load('tram-static');
  stubs['@/tram-static'] = { ...original, getTramStopServiceStatus: id => state.closed
    ? { serviceStatus: 'temporarily_closed' } : original.getTramStopServiceStatus(id) };
  const register = refresh => { registrations.push(refresh); };
  function expand(node) {
    if (Array.isArray(node)) {
      const keys = node.filter(item => item?.key != null).map(item => item.key);
      assert.equal(new Set(keys).size, keys.length, `Duplicate sibling keys: ${keys}`);
      return node.map(expand);
    }
    if (!node?.props) return node;
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return { ...node, props: { ...node.props, children: expand(node.props.children) } };
  }
  const render = (mode, favorite) => expand(mode === 'bus' ? load('components/saved-bus-ui').HomeFavoriteBus({ favorite, unavailable: false, registerRefresh: register })
    : mode === 'mtr' || mode === 'light_rail' ? load('components/home-favorite-railway').HomeFavoriteRailway({ favorite, registerRefresh: register })
      : mode === 'ferry' ? load('components/home-favorite-ferry').HomeFavoriteFerry({ favorite, now: state.now.wall })
        : mode === 'tram' ? load('components/home-favorite-tram').HomeFavoriteTram({ favorite, registerRefresh: register })
          : load('components/home-favorite-gmb').HomeFavoriteGmb({ favorite, registerRefresh: register }));
  const read = payload => ({ payload, receivedAt: clock, serverNow: at, retryAt: clock.monotonic });
  function rail(station, platforms) {
    return read(load('light-rail-realtime').parseLightRailForecast({ status: 1, station_id: station, system_time: '2026-11-30 12:20:00', platform_list: platforms }, station));
  }
  const train = (dest, minutes, overrides = {}) => ({ route_no: '751', special: 0, dest_en: dest === '友愛' ? 'Yau Oi' : 'Tin Yat', dest_ch: dest,
    time_en: typeof minutes === 'number' ? `${minutes} mins` : minutes, time_ch: typeof minutes === 'number' ? `${minutes} 分鐘` : minutes,
    arrival_departure: 'A', stop: 0, ...overrides });
  const favorite = (mode, stationId = '380', directionId = '2') => ({ id: `fixture:${mode}:${stationId}:${directionId}`, mode,
    lineId: mode === 'mtr' ? 'TML' : '751', stationId: mode === 'mtr' ? 'TIS' : stationId, directionId, lineSnapshot: { zh: '路線', en: 'Line' }, stationSnapshot: { zh: '站', en: 'Station' } });
  const bus = { id: 'bus:fixture', mode: 'bus', station: { zh: '深圳灣口岸', en: 'Shenzhen Bay Port' }, destination: { zh: '元朗', en: 'Yuen Long' },
    target: { source: 'nlb', number: 'B2', routeId: '37', stopId: '100', stopSeq: 12 } };
  state.bus = { snapshot: { target: bus.target, match: 'matched', receivedAt: at, generatedAt: at,
    entries: [{ arrivalAt: at + 180000 }, { arrivalAt: at + 420000 }] }, loading: false };
  const gmb = { mode: 'gmb', id: '2009246:2:1:101', routeId: 2009246, routeCode: '2', region: 'KLN', routeSeq: 2,
    stopSeq: 1, stopId: 101, stopName: { en: 'Whampoa Garden', 'zh-HK': '黃埔花園' }, destination: { en: 'Kowloon Tong', 'zh-HK': '九龍塘' } };
  state.gmb = read({ kind: 'eta', first: false, eta: { kind: 'ready', generatedAt: at,
    data: { kind: 'forecast', stopId: 101, entries: [{ kind: 'live', sequence: 1, timestamp: at + 180000, diff: 3, remarks: {} }] } } });
  state.tram = { status: 'ready', receivedAt: at, entries: [{ status: 'live', destination: '筲箕灣', minutes: 3, arrivalAt: at + 180000 }] };
  return { load, state, expand, render, read, rail, train, favorite, bus, gmb, calls, pulls, pushes, registrations, snapshot,
    labels: load('i18n').messages[locale], resize: (w, scale = 1) => { width = w; fontScale = scale; } };
}
function normal(h) {
  const platform = (platform_id, ...route_list) => ({ platform_id, route_list });
  const mtr = h.favorite('mtr', 'TIS', 'UP');
  h.state.mtr = h.read(h.load('mtr-realtime').parseMtrForecast({ status: 1, sys_time: '2026-11-30 12:20:00', curr_time: '2026-11-30 12:20:00',
    data: { 'TML-TIS': { curr_time: '2026-11-30 12:20:00', sys_time: '2026-11-30 12:20:00',
      UP: [{ dest: 'TUM', seq: '1', plat: '1', time: '2026-11-30 12:24:00', timeType: 'A' }],
      DOWN: [{ dest: 'WKS', seq: '1', plat: '2', time: '2026-11-30 12:25:00', timeType: 'D' }] } } }, 'TML', 'TIS'));
  h.state.lightRail = h.rail('430', [platform(3, h.train('友愛', 4))]);
  return { bus: h.bus, mtr, light_rail: h.favorite('light_rail', '430', '2'), gmb: h.gmb,
    tram: h.load('tram-favorite-identity').tramFavoriteOptions(99101)[0],
    ferry: { mode: 'ferry', id: 'hkkf:route:3:outbound', operatorId: 'hkkf', routeId: 3, directionId: 'outbound' } };
}

module.exports = { normal, harness, nodes, text, flatten, hk, at, clock, Fragment };
