const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

function mount() {
  const frames = new Map();
  let frame;
  let locale = 'zh-HK';
  let currentTime = 1000;
  let timerId = 0;
  let keyboardDismissals = 0;
  let failPush = false;
  let failStorage = false;
  let delayRead;
  const timers = new Map();
  const focus = new Set();
  const alerts = [], announced = [], pushed = [], writes = [];
  const disk = new Map();
  const react = {
    useState(initial) {
      const f = frame, index = f.cursor++;
      if (!(index in f.slots)) f.slots[index] = typeof initial === 'function' ? initial() : initial;
      return [f.slots[index], (value) => {
        f.slots[index] = typeof value === 'function' ? value(f.slots[index]) : value;
        f.dirty = true;
      }];
    },
    useRef(current) { return frame.slots[frame.cursor++] ??= { current }; },
    useMemo(factory, deps) {
      const i = frame.cursor++, old = frame.slots[i];
      if (!old || deps.some((value, index) => !Object.is(value, old.deps[index]))) frame.slots[i] = { value: factory(), deps };
      return frame.slots[i].value;
    },
    useEffect(effect, deps) {
      const f = frame, i = f.cursor++, old = f.slots[i];
      if (!old || deps.some((value, index) => !Object.is(value, old.deps[index]))) f.effects.push(() => {
        old?.cleanup?.(); f.slots[i] = { deps, cleanup: effect() };
      });
    },
  };
  react.useCallback = (fn, deps) => react.useMemo(() => fn, deps);
  react.useLayoutEffect = react.useEffect;
  react.useSyncExternalStore = (subscribe, snapshot) => {
    const [value, set] = react.useState(snapshot);
    react.useEffect(() => { const unsubscribe = subscribe(() => set(snapshot())); set(snapshot()); return unsubscribe; }, [subscribe, snapshot]);
    return value;
  };
  const native = Object.fromEntries(['ActivityIndicator', 'FlatList', 'Pressable', 'TextInput', 'View'].map((key) => [key, key]));
  Object.assign(native, { StyleSheet: { create: (value) => value },
    Keyboard: { dismiss() { keyboardDismissals++; } },
    Alert: { alert: (...args) => alerts.push(args) },
    AccessibilityInfo: { announceForAccessibility: (text) => announced.push(text) },
  });
  class SQLiteStorage {
    constructor(name) { assert.equal(name, 'global-search-history.db'); }
    async getItem(key) { if (delayRead) await delayRead; return disk.get(key) ?? null; }
    async setItem(key, update) {
      if (failStorage) throw Error('Injected storage failure');
      const next = update(disk.get(key) ?? null);
      writes.push(next); disk.set(key, next);
    }
  }
  const modules = new Map();
  const stubs = {
    react, 'react-native': native, 'expo-sqlite': {}, 'expo-sqlite/kv-store': { SQLiteStorage },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { useRouter: () => ({ push(href) { if (failPush) throw Error('Push failed'); pushed.push(href); } }),
      useFocusEffect(fn) { react.useEffect(() => {
        const entry = { fn, cleanup: fn() }; focus.add(entry);
        return () => { entry.cleanup?.(); focus.delete(entry); };
      }, [fn]); } },
    '@/language': { useLanguage: () => ({ copy: load('i18n').messages[locale], locale }) },
    '@/bus-hooks': { useBusCatalogue: () => ({ feeds: {}, failed: {}, loading: false, retry() {} }) },
    '@/gmb-query-hooks': { useGmbSearch: () => ({ retry() {} }) },
    '@/hkkf-query-hooks': { useHkkfRoutes: () => ({ retry() {} }) },
    '@/nearby-bus-data': { readBusStopsForSearch: async () => [] },
    '@/components/ui': { AppText: 'AppText', Icon: 'Icon', EmptyState: 'EmptyState' },
    '@/components/search-harbour-illustration': { SearchHarbourIllustration: 'Illustration' },
    '@/components/gmb-status': { GmbSearchNotice: 'GmbSearchNotice' },
    '@/components/hkkf-search-notice': { HkkfSearchNotice: 'HkkfSearchNotice' },
  };
  function after(fn, ms) { timers.set(++timerId, { fn, at: currentTime + ms }); return timerId; }
  function load(name) {
    if (modules.has(name)) return modules.get(name).exports;
    const base = join(__dirname, '../src', name + '.ts');
    const file = existsSync(base) ? base : base + 'x';
    const mod = { exports: {} }; modules.set(name, mod);
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } });
    new Function('module', 'exports', 'require', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', outputText)(
      mod, mod.exports, (id) => {
        if (Object.hasOwn(stubs, id)) return stubs[id];
        if (id.startsWith('@/')) return load(id.slice(2));
        if (id.startsWith('.')) return require(resolve(dirname(file), id));
        return require(id);
      }, after, (id) => timers.delete(id), (fn) => after(fn, 16), (id) => timers.delete(id));
    return mod.exports;
  }
  function renderComponent(key, component, props) {
    const f = frames.get(key) ?? { slots: [], cursor: 0, effects: [], dirty: false };
    frames.set(key, f);
    let tree;
    for (let i = 0; i < 12; i++) {
      f.cursor = 0; f.effects = []; f.dirty = false;
      const previous = frame; frame = f;
      tree = component(props); frame = previous;
      f.effects.forEach((effect) => effect());
      if (!f.dirty) return tree;
    }
    assert.fail('Render loop');
  }
  stubs['@/nearby-bus-data'] = { ...load('nearby-bus-data'), readBusStopsForSearch: async () => [] };
  const SearchScreen = load('app/search').default;
  const History = load('components/global-search-history').GlobalSearchHistory;
  function render() { return renderComponent('screen', SearchScreen); }
  function history(screen = render()) {
    const element = nodes(list(screen).ListHeaderComponent).find((node) => node.type === History);
    if (!element) { frames.delete('history'); return null; }
    return renderComponent('history', History, element.props);
  }
  function advance(ms = 180) {
    currentTime += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= currentTime) { timers.delete(id); timer.fn(); }
  }
  async function flush() {
    for (let i = 0; i < 4; i++) { render(); await new Promise(setImmediate); }
    return render();
  }
  return { render, history, flush, advance, disk, alerts, announced, pushed, writes,
    keyboard: () => keyboardDismissals,
    labels: () => load('i18n').messages[locale],
    locale(value) { locale = value; },
    failNavigation(value) { failPush = value; },
    failStorage(value) { failStorage = value; },
    delayHistory(promise) { delayRead = promise; },
    focus() { for (const entry of focus) { entry.cleanup?.(); entry.cleanup = entry.fn(); } },
    async seed(queries) {
      disk.set('global-search-history:v1', JSON.stringify({ version: 1, items: queries.map((query, index) => ({ query, lastUsedAt: 1000 - index })) }));
      render(); await flush();
    },
  };
}

function nodes(value) {
  if (Array.isArray(value)) return value.flatMap(nodes);
  return value?.props ? [value, ...nodes(value.props.children)] : [];
}
const find = (tree, type) => nodes(tree).find((node) => node.type === type);
const input = (screen) => find(screen, 'TextInput').props;
const list = (screen) => find(screen, 'FlatList').props;
const tags = (tree) => nodes(tree).filter((node) => node.type === 'Pressable' && node.props.onLongPress);
const button = (tree, label) => nodes(tree).find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === label);
const submit = (screen, text) => input(screen).onSubmitEditing({ nativeEvent: { text } });
const saved = (h) => JSON.parse(h.disk.get('global-search-history:v1') ?? '{"items":[]}').items;

test('Empty first use hides history; typing, composition, debounce, focus and clearing do not save', async () => {
  const h = mount();
  assert.equal(h.history(await h.flush()), null);
  for (const text of ['t', 'tian', '天', '天水围']) {
    input(h.render()).onChangeText(text); h.render(); h.advance(); await h.flush();
    assert.equal(h.history(), null);
  }
  h.focus(); await h.flush();
  input(h.render()).onChangeText(''); await h.flush();
  assert.equal(h.writes.length, 0);
  assert.deepEqual(saved(h), []);
});

test('Keyboard Search uses the final native submitted text and persists without waiting for debounce', async () => {
  const h = mount(); await h.flush();
  input(h.render()).onChangeText('tian');
  submit(h.render(), '  天水围  ');
  const screen = await h.flush();
  assert.equal(input(screen).value, '  天水围  ');
  assert.equal(saved(h)[0].query, '天水围');
  assert.equal(saved(h).length, 1);
  assert.equal(h.history(screen), null);
  assert.equal(h.keyboard(), 1);
  assert.ok(list(screen).data.some((row) => row.type === 'result' && row.result.kind === 'mtr_station'));
  submit(screen, '   '); await h.flush();
  assert.equal(h.writes.length, 1, 'Empty submit does not persist');
});

test('Valid result activation records the current keyword once; unavailable results and failed navigation do not', async () => {
  const h = mount();
  input(await h.flush()).onChangeText('天水围'); h.render(); h.advance();
  const screen = await h.flush();
  const row = list(screen).data.find((row) => row.type === 'result' && row.result.kind === 'mtr_station');
  assert.ok(row);
  const rendered = list(screen).renderItem({ item: row });
  rendered.props.onPress({ kind: 'unknown' }); await h.flush();
  assert.equal(h.writes.length, 0);
  h.failNavigation(true); rendered.props.onPress(row.result); await h.flush();
  assert.equal(h.writes.length, 0);
  h.failNavigation(false); rendered.props.onPress(row.result); rendered.props.onPress(row.result);
  await h.flush();
  assert.equal(h.writes.length, 1);
  assert.equal(saved(h)[0].query, '天水围');
  assert.equal(h.pushed[0].pathname, '/mtr/[kind]');
  h.focus(); await h.flush();
  assert.equal(h.writes.length, 1, 'Returning from detail does not write again');
});

test('Eight recent tags, expand/collapse, full long keyword and 44pt targets retain bilingual semantics', async () => {
  const h = mount(); const long = '非常長的搜尋關鍵字 ' + 'English '.repeat(8);
  await h.seed([long, ...Array.from({ length: 11 }, (_, index) => 'Route ' + index)]);
  for (const language of ['zh-HK', 'en']) {
    h.locale(language);
    let tree = h.history(); const labels = h.labels().search.history;
    assert.equal(tags(tree).length, 8);
    assert.ok(nodes(tree).some((node) => node.props.children === labels.title));
    assert.equal(tags(tree)[0].props.accessibilityLabel, long.trim());
    assert.equal(find(tags(tree)[0], 'AppText').props.numberOfLines, 1);
    assert.equal(find(tags(tree)[0], 'AppText').props.ellipsizeMode, 'tail');
    const style = tags(tree)[0].props.style({ pressed: false })[0];
    assert.equal(style.maxWidth, '100%'); assert.ok(style.minHeight >= 44 && style.minWidth >= 44);
    button(tree, labels.showMore).props.onPress(); tree = h.history();
    assert.equal(tags(tree).length, 12);
    assert.equal(button(tree, labels.showLess).props.accessibilityState.expanded, true);
    button(tree, labels.showLess).props.onPress();
    assert.equal(tags(h.history()).length, 8);
  }
  tags(h.history())[0].props.onPress();
  assert.equal(input(await h.flush()).value, long.trim(), 'Search the complete keyword, not its truncated visual label');
});

test('Icon-only history toggle appears only above eight items and stays paired with the final keyword', async () => {
  for (const count of [0, 1, 8, 9, 30]) {
    const h = mount(); await h.seed(Array.from({ length: count }, (_, i) => 'Route ' + i));
    for (const language of ['zh-HK', 'en']) {
      h.locale(language);
      let tree = h.history();
      const labels = h.labels().search.history;
      const toggle = button(tree, labels.showMore);
      assert.equal(!!toggle, count > 8);
      assert.equal(tags(tree).length, Math.min(count, 8));
      if (!toggle) continue;
      assert.equal(toggle.props.accessibilityRole, 'button');
      assert.equal(toggle.props.accessibilityLabel, language === 'en' ? 'Show more recent searches' : '展開更多搜尋記錄');
      assert.equal(toggle.props.accessibilityState.expanded, false);
      assert.equal(find(toggle, 'AppText'), undefined, 'No visible expand/collapse text');
      assert.equal(find(toggle, 'Icon').props.name, 'chevron.down');
      const owner = nodes(tree).find(({ props }) => Array.isArray(props.children) && props.children.includes(toggle));
      assert.ok(owner && owner.type === 'View');
      assert.equal(owner.props.children[0], tags(tree).at(-1), 'Last tag and toggle share one unbroken row');
      const tail = owner.props.style;
      assert.equal(tail.flexDirection, 'row');
      assert.equal(tail.flexWrap, undefined);
      assert.equal(tail.justifyContent, 'space-between');
      assert.equal(tail.alignItems, 'center');
      assert.equal(tail.flexGrow, 1); assert.equal(tail.flexShrink, 0);
      assert.equal(tail.maxWidth, '100%');
      const iconStyle = toggle.props.style({ pressed: false })[0];
      const tagStyle = tags(tree).at(-1).props.style({ pressed: false })[0];
      assert.ok(iconStyle.width >= 44 && iconStyle.height >= 44);
      assert.equal(iconStyle.width, iconStyle.height);
      assert.equal(iconStyle.flexShrink, 0);
      assert.ok(tail.minWidth >= 44 + iconStyle.width + tail.gap, 'Reserve room for a usable tag and the entire button');
      assert.equal(iconStyle.backgroundColor, tagStyle.backgroundColor);
      assert.equal(iconStyle.borderRadius, tagStyle.borderRadius);
      toggle.props.onPress(); tree = h.history();
      const collapse = button(tree, labels.showLess);
      assert.equal(tags(tree).length, count);
      assert.equal(collapse.props.accessibilityLabel, language === 'en' ? 'Show fewer recent searches' : '收起搜尋記錄');
      assert.equal(find(collapse, 'AppText'), undefined);
      assert.equal(find(collapse, 'Icon').props.name, 'chevron.up');
      assert.equal(collapse.props.accessibilityState.expanded, true);
      const expandedOwner = nodes(tree).find(({ props }) => Array.isArray(props.children) && props.children.includes(collapse));
      assert.equal(expandedOwner.key, owner.key, 'Keep the toggle identity across expansion for accessibility focus');
      collapse.props.onPress();
      assert.equal(tags(h.history()).length, 8);
      assert.equal(h.writes.length, 0, 'Layout interaction must not write history');
    }
  }
});

test('The final paired history tag retains full replay, long-press deletion and updated toggle visibility', async () => {
  const h = mount(); const queries = Array.from({ length: 9 }, (_, i) => 'Route ' + i);
  queries[7] = '天水围 ' + 'Long keyword '.repeat(4).trim();
  await h.seed(queries);
  let tree = h.history();
  tags(tree).at(-1).props.onPress();
  assert.equal(input(await h.flush()).value, queries[7]);
  input(h.render()).onChangeText(''); await h.flush();
  tree = h.history();
  const removed = tags(tree).at(-1).props.accessibilityLabel;
  tags(tree).at(-1).props.onLongPress();
  h.alerts.at(-1)[2].find((item) => item.style === 'destructive').onPress(); await h.flush();
  assert.equal(saved(h).length, 8);
  assert.ok(!saved(h).some(({ query }) => query === removed));
  assert.equal(button(h.history(), h.labels().search.history.showMore), undefined);
});

test('History activation searches the complete keyword immediately, hides history and never auto-opens a result', async () => {
  const h = mount(); await h.seed(['洪水桥', '天水围']);
  const tree = h.history();
  tags(tree)[1].props.onPress();
  const screen = await h.flush();
  assert.equal(input(screen).value, '天水围');
  assert.equal(h.history(screen), null);
  assert.equal(saved(h)[0].query, '天水围');
  assert.equal(h.keyboard(), 1); assert.deepEqual(h.pushed, []);
  assert.ok(list(screen).data.some((row) => row.type === 'result' && row.result.kind === 'mtr_station'));
  input(screen).onChangeText('');
  assert.equal(tags(h.history(await h.flush()))[0].props.accessibilityLabel, '天水围');
});

test('History respects an existing category scope instead of broadening the search', async () => {
  const h = mount(); await h.seed(['天水围']);
  const intro = list(h.render()).ListEmptyComponent;
  intro.props.onChoose('transport_stop');
  tags(h.history())[0].props.onPress();
  const screen = await h.flush();
  assert.ok(list(screen).data.some((row) => row.type === 'result'));
  assert.ok(list(screen).data.filter((row) => row.type === 'group').every((row) => row.kind === 'transport_stop'));
});

test('Long press and VoiceOver remove action delete only the chosen entry after confirmation', async () => {
  const h = mount(); await h.seed(['天水围', '洪水桥']);
  let tree = h.history(); const labels = h.labels().search.history;
  tags(tree)[0].props.onLongPress();
  assert.equal(h.alerts.at(-1)[0], labels.remove);
  h.alerts.at(-1)[2].find((item) => item.style === 'cancel').onPress?.();
  assert.equal(saved(h).length, 2);
  h.alerts.at(-1)[2].find((item) => item.style === 'destructive').onPress(); await h.flush();
  assert.deepEqual(saved(h).map(({ query }) => query), ['洪水桥']);
  tree = h.history();
  assert.equal(tags(tree)[0].props.accessibilityActions[0].label, labels.remove);
  tags(tree)[0].props.onAccessibilityAction({ nativeEvent: { actionName: 'remove' } });
  h.alerts.at(-1)[2].find((item) => item.style === 'destructive').onPress(); await h.flush();
  assert.equal(h.history(), null); assert.deepEqual(h.announced, [labels.removed, labels.removed]);
});

test('Clear cancellation preserves history and confirmed clear immediately disappears and stays cleared on focus', async () => {
  const h = mount(); await h.seed(['天水围', 'B2']);
  button(h.history(), h.labels().search.history.clear).props.onPress();
  assert.equal(h.alerts.at(-1)[0], '清除搜尋記錄？');
  assert.deepEqual(h.alerts.at(-1)[2].map(({ text }) => text), ['取消', '清除全部']);
  h.locale('en');
  const labels = h.labels().search.history;
  button(h.history(), labels.clear).props.onPress();
  const alert = h.alerts.at(-1);
  assert.equal(alert[0], 'Clear search history?');
  assert.deepEqual(alert[2].map(({ text }) => text), ['Cancel', 'Clear All']);
  alert[2][0].onPress?.(); await h.flush(); assert.equal(saved(h).length, 2);
  button(h.history(), labels.clear).props.onPress();
  h.alerts.at(-1)[2][1].onPress(); await h.flush();
  assert.equal(h.history(), null); assert.deepEqual(saved(h), []);
  h.focus(); await h.flush(); assert.equal(h.history(), null);
  assert.equal(h.announced.at(-1), labels.cleared);
});

test('History loading never blocks real search results, and failed deletion does not claim success', async () => {
  const h = mount(); h.delayHistory(new Promise(() => {}));
  input(h.render()).onChangeText('天水围'); h.render(); h.advance();
  assert.ok(list(await h.flush()).data.some((row) => row.type === 'result' && row.result.kind === 'mtr_station'));
  const loaded = mount(); await loaded.seed(['B2']); loaded.failStorage(true);
  tags(loaded.history())[0].props.onLongPress();
  loaded.alerts.at(-1)[2].find((item) => item.style === 'destructive').onPress();
  await loaded.flush();
  assert.equal(loaded.alerts.at(-1)[0], loaded.labels().search.history.unavailable);
  assert.equal(saved(loaded).length, 1); assert.deepEqual(loaded.announced, []);
});

test('Failed keyword saves show one failure notice without blocking search or causing an alert storm', async () => {
  const h = mount(); await h.flush(); h.failStorage(true);
  submit(h.render(), '天水围'); submit(h.render(), '天水圍');
  const screen = await h.flush();
  assert.deepEqual(saved(h), []);
  assert.equal(h.alerts.filter(([title]) => title === h.labels().search.history.unavailable).length, 1);
  assert.ok(list(screen).data.some((row) => row.type === 'result' && row.result.kind === 'mtr_station'));
  h.failStorage(false); submit(screen, '天水围'); await h.flush();
  assert.equal(saved(h)[0].query, '天水围');
});
