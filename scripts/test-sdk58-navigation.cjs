const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const { TabRouter } = require('expo-router/build/react-navigation/routers/TabRouter');
const { createInitialState } = require('expo-router/build/react-navigation/core/createInitialState');
const { appendMissingPlaceholderTabRoutes } = require('expo-router/build/standard-navigation/appendMissingPlaceholderTabRoutes');

function harness() {
  const names = ['index', 'nearby', 'explore', 'saved'];
  const config = { routeNames: names, routeGetIdList: {} };
  const router = TabRouter({});
  let state = createInitialState({ ...config, parentChain: 'sdk58-bar-test' });
  let focused = true;
  let keyboard = false;
  let prevented = false;
  let cursor = 0;
  const hooks = [];
  const events = [];
  const modules = new Map();
  const react = {
    useRef(value) { const i = cursor++; return hooks[i] ??= { current: value }; },
    useMemo(factory, dependencies) {
      const i = cursor++;
      const old = hooks[i];
      if (!old || dependencies.some((value, index) => !Object.is(value, old.dependencies[index]))) {
        hooks[i] = { value: factory(), dependencies };
      }
      return hooks[i].value;
    },
  };
  const stubs = {
    react,
    'expo-router': { useNavigation: () => ({
      // The bar belongs to the parent route; this is not the child Tab state.
      getState() { throw new Error('Custom bar must use its supplied SDK 58 view state'); },
      isFocused: () => focused,
    }) },
    'react-native': { View: 'View', Pressable: 'Pressable', StyleSheet: { create: (styles) => styles },
      Keyboard: { isVisible: () => keyboard } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }) },
    'react-native-gesture-handler': { GestureDetector: 'GestureDetector', Gesture: { Pan() {
      const gesture = { config: {} };
      for (const name of ['enabled', 'runOnJS', 'maxPointers', 'activeOffsetX', 'failOffsetY', 'onBegin', 'onEnd', 'hitSlop']) {
        gesture[name] = (value) => { gesture.config[name] = value; return gesture; };
      }
      return gesture;
    } } },
    '@/components/ui': { AppText: 'AppText' },
  };
  function load(name) {
    if (modules.has(name)) return modules.get(name).exports;
    const mod = { exports: {} };
    modules.set(name, mod);
    const file = join(__dirname, '../src', name + (name === 'theme' ? '.ts' : '.tsx'));
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    } });
    new Function('module', 'exports', 'require', outputText)(mod, mod.exports, (id) => {
      if (Object.hasOwn(stubs, id)) return stubs[id];
      return id.startsWith('@/') ? load(id.slice(2)) : require(id);
    });
    return mod.exports;
  }
  function navigate(name) {
    const result = router.getStateForAction(state, { type: 'NAVIGATE', payload: { name } }, config);
    assert.ok(result.state);
    state = result.state;
  }
  navigate('index');
  const { FloatingTabBar } = load('components/floating-tab-bar');
  function render(labels = names) {
    cursor = 0;
    const descriptors = Object.fromEntries(names.map((name, index) => {
      const route = state.routes.find((route) => route.name === name) ?? { name, key: name };
      return [route.key, { route, options: { title: labels[index] } }];
    }));
    const viewState = appendMissingPlaceholderTabRoutes(state, descriptors);
    return FloatingTabBar({ state: viewState, descriptors,
      emitter: { emit(event) { events.push(event); return { defaultPrevented: prevented }; } },
      navigateToTab(key) { navigate(viewState.routes.find((route) => route.key === key).name); },
    });
  }
  return {
    render, events,
    renderSwipe(navigation) {
      cursor = 0;
      return load('components/tab-swipe').useTabSwipe(navigation).config;
    },
    state: () => state,
    focus(value) { focused = value; },
    keyboard(value) { keyboard = value; },
    prevent(value) { prevented = value; },
  };
}

const buttons = (tree) => tree.props.children.props.children;
const selected = (tree) => buttons(tree).find((button) => button.props.accessibilityState.selected).props.accessibilityLabel;

test('SDK 58 custom bar shows four lazy tabs and navigates via supplied route keys', () => {
  const h = harness();
  const tree = h.render(['首頁', '附近', '探索', '收藏']);
  assert.equal(h.state().routes.length, 1);
  assert.equal(buttons(tree).length, 4);
  assert.equal(selected(tree), '首頁');
  buttons(tree)[3].props.onPress();
  assert.deepEqual(h.state().routes.map((route) => route.name), ['index', 'saved']);
  const pan = h.render().props.gesture.config;
  pan.onBegin();
  pan.onEnd({ translationX: 100, translationY: 0 }, true);
  assert.equal(h.state().routes[h.state().index].name, 'explore');
  assert.equal(h.state().routes.length, 3, 'Nearby remains unmounted');
  assert.equal(selected(h.render()), 'explore');
});

test('SDK 58 content swipe accepts untyped cold Tab state and rejects untyped Stack state', () => {
  const h = harness();
  const routeNames = ['index', 'nearby', 'explore', 'saved'];
  let state = createInitialState({ routeNames, parentChain: 'sdk58-cold-content' });
  assert.equal(state.type, undefined);
  const router = TabRouter({});
  let calls = 0;
  const navigation = {
    getState: () => state,
    isFocused: () => true,
    navigate(name, params) {
      calls++;
      const result = router.getStateForAction(state, { type: 'NAVIGATE', payload: { name, params } },
        { routeNames, routeGetIdList: {} });
      assert.ok(result.state);
      state = result.state;
    },
  };
  const pan = h.renderSwipe(navigation);
  pan.onBegin();
  pan.onEnd({ translationX: -100, translationY: 0 }, true);
  assert.equal(state.routes[state.index].name, 'nearby');
  assert.equal(calls, 1);
  for (const type of [undefined, 'stack']) {
    state = { ...state, type, routeNames: ['(tabs)', 'bus/route', 'search'] };
    pan.onBegin();
    pan.onEnd({ translationX: -100, translationY: 0 }, true);
    assert.equal(calls, 1, 'Detail Stack must never consume a Tab swipe');
  }
});

test('SDK 58 bar rejects a gesture started before navigation and consumes one gesture once', () => {
  const h = harness();
  const tree = h.render();
  const pan = tree.props.gesture.config;
  pan.onBegin();
  buttons(tree)[2].props.onPress();
  h.render();
  pan.onEnd({ translationX: -100, translationY: 0 }, true);
  assert.equal(selected(h.render()), 'explore');
  pan.onBegin();
  pan.onEnd({ translationX: -100, translationY: 0 }, true);
  h.render();
  pan.onEnd({ translationX: 100, translationY: 0 }, true);
  assert.equal(selected(h.render()), 'saved');
});

test('SDK 58 bar preserves event prevention, focus, keyboard and bilingual tab semantics', () => {
  const h = harness();
  const tree = h.render(['Home', 'Nearby', 'Explore', 'Saved']);
  h.prevent(true);
  buttons(tree)[1].props.onPress();
  assert.equal(selected(h.render()), 'index');
  assert.equal(h.events[0].type, 'tabPress');
  assert.equal(h.events[0].target, 'nearby');
  buttons(tree)[1].props.onLongPress();
  assert.equal(h.events[1].type, 'tabLongPress');
  const pan = h.render().props.gesture.config;
  for (const guard of ['focus', 'keyboard']) {
    h[guard](guard === 'keyboard');
    pan.onBegin();
    pan.onEnd({ translationX: -100, translationY: 0 }, true);
    assert.equal(h.state().routes[h.state().index].name, 'index');
    h[guard](guard !== 'keyboard');
  }
});
