const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const ts = require('typescript');
const { Fragment } = require('react');
const flatten = value => Object.assign({}, ...(Array.isArray(value) ? value.flat(Infinity) : [value]).filter(Boolean));
const nodes = value => Array.isArray(value) ? value.flatMap(nodes) : value?.props ? [value, ...nodes(value.props.children)] : [];
const text = value => Array.isArray(value) ? value.map(text).join('') : value?.props ? text(value.props.children)
  : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const granted = { granted: true, canAskAgain: true, status: 'granted', ios: { accuracy: 'full' } };
function environment(t, { locale = 'zh-HK', permission = granted, services = true, recent = null, dev = false, restaurantRepository, nativeMap = false, getDatabase } = {}) {
  const requests = [], logs = [], listeners = new Set(), pushes = [], cameras = [];
  const calls = { permission: 0, services: 0, recent: 0, prompt: 0 };
  let permissionReply = granted, params = {}, focused = true, activeTab = 'nearby', dirty = false, mounted = false, current, cursor = 0;
  let rootComponent, rootProps = {}, tree;
  const contexts = new Map();
  const appState = { currentState: 'active', addEventListener: (_event, fn) => { listeners.add(fn); return { remove: () => listeners.delete(fn) }; } };
  const react = {
    useState(initial) {
      const context = current, i = cursor++;
      if (!context.slots[i]) context.slots[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [context.slots[i].value, next => { const previous = context.slots[i].value;
        context.slots[i].value = typeof next === 'function' ? next(previous) : next;
        if (!Object.is(previous, context.slots[i].value)) dirty = true;
      }];
    },
    useRef(initial) { const i = cursor++; return current.slots[i] ??= { current: initial }; },
    useMemo(fn, deps) { const i = cursor++; const previous = current.slots[i];
      if (!previous || deps.some((value, j) => !Object.is(value, previous.deps[j]))) current.slots[i] = { value: fn(), deps };
      return current.slots[i].value;
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(fn, deps) { const i = cursor++, context = current, previous = context.slots[i];
      if (!previous || !deps || deps.some((value, j) => !Object.is(value, previous.deps?.[j]))) {
        context.slots[i] = { deps, cleanup: previous?.cleanup, effect: fn };
      }
    },
    useImperativeHandle(ref, fn, deps) { react.useEffect(() => { if (ref) ref.current = fn(); return () => { if (ref) ref.current = null; }; }, [ref, ...deps]); },
  };
  react.useSyncExternalStore = (subscribe, getSnapshot) => {
    const [snapshot, setSnapshot] = react.useState(getSnapshot);
    react.useEffect(() => {
      const update = () => setSnapshot(getSnapshot());
      const unsubscribe = subscribe(update);
      update();
      return unsubscribe;
    }, [subscribe, getSnapshot]);
    return snapshot;
  };
  react.useLayoutEffect = react.useEffect;
  const navigation = { isFocused: () => focused, getState: () => ({ routes: [{ key: 'nearby', params }, { key: 'index' }], index: activeTab === 'nearby' ? 0 : 1 }),
    dispatch(action) { if (action.type === 'SET_PARAMS') { params = { ...params, ...action.payload.params }; dirty = true; } } };
  const stubs = {
    react,
    'react-native': { View: 'View', ScrollView: 'ScrollView', FlatList: 'FlatList', SafeAreaView: 'SafeAreaView', Modal: 'Modal', TextInput: 'TextInput',
      Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator', AppState: appState,
      StyleSheet: { create: value => value, hairlineWidth: 0.5, absoluteFill: { position: 'absolute' } },
      useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
      Alert: { alert() {} }, Keyboard: { dismiss() {} }, Linking: { async openSettings() {} } },
    'expo-router': { useRouter: () => ({ push: href => pushes.push(href), setParams: next => { params = { ...params, ...next }; dirty = true; } }),
      useLocalSearchParams: () => params, useRoute: () => ({ key: 'nearby' }), useNavigation: () => navigation,
      useFocusEffect: fn => react.useEffect(() => focused ? fn() : undefined, [focused, fn]) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ bottom: 0 }) },
    'react-native-maps': { __esModule: true, default: 'MapView', Marker: 'Marker' },
    'expo-location': {
      Accuracy: { High: 4, Balanced: 3 },
      async hasServicesEnabledAsync() { calls.services++; return services; },
      async getForegroundPermissionsAsync() { calls.permission++; return permission; },
      async requestForegroundPermissionsAsync() { calls.prompt++; permission = await permissionReply; return permission; },
      async getLastKnownPositionAsync(options) { calls.recent++; assert.deepEqual(options, { maxAge: 10000, requiredAccuracy: 50 }); return recent; },
      getCurrentPositionAsync(options) { assert.equal(options.accuracy, 3); return new Promise((resolve, reject) => requests.push({ resolve, reject })); },
    },
    '@/components/ui': { AppText: 'AppText', Icon: 'Icon', Filters: ({ options, selected, onSelect }) => ({ type: 'ScrollView', props: { horizontal: true,
      children: options.map(([key, label]) => ({ type: 'Pressable', key, props: { accessibilityState: { selected: key === selected }, onPress: () => onSelect(key), children: label } })) } }) },
    '@/components/map-boundary': { MapBoundary: 'MapBoundary' },
    '@/components/tab-swipe': { TabSwipeRegion: 'TabSwipeRegion' },
    '@/components/facility-selection-card': { FacilitySelectionCard: 'FacilitySelectionCard', FacilityDetails: 'FacilityDetails',
      facilityDistance: (distance, labels) => distance < 1000 ? labels.metres(Math.round(distance)) : labels.kilometres(Math.round(distance/100)/10),
      FacilityServiceNotice: 'FacilityServiceNotice', SharedPetRules: 'SharedPetRules', PetGardenTypeBadge: 'PetGardenTypeBadge' },
    '@/components/nearby-search-sheet': { NearbySearchSheet: 'NearbySearchSheet' },
    '@/facility-favorite-hooks': { async loadFacilityFavorites() {} },
    '@/restaurants': restaurantRepository ?? { restaurantSource: require('../../assets/data/fehd-restaurants-manifest.json'),
      restaurantStatus: () => 'ready', subscribeRestaurants: () => () => {},
      async readRestaurantViewport() { return {items:[],clusters:[],total:0}; },
      async readRestaurantList() { return {items:[],hasMore:false,total:0}; }, async searchRestaurants() { return {facilities:[],total:0}; } },
    '@/language': { useLanguage: () => ({ locale, copy: load('i18n').messages[locale] }) },
    '@/database': { getDatabase() { throw Error('Location must not open a user database'); } },
  };
  const modules = new Map(), root = resolve(__dirname, '../..');
  function load(name) {
    if (modules.has(name)) return modules.get(name).exports;
    const base = join(root, 'src', name + '.ts'), file = existsSync(base) ? base : base + 'x';
    const mod = { exports: {} }; modules.set(name, mod);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    new Function('module', 'exports', 'require', '__DEV__', 'console', code)(mod, mod.exports, id => {
      if (Object.hasOwn(stubs, id)) return stubs[id];
      return id.startsWith('@/') ? load(id.slice(2)) : id.startsWith('.') ? require(resolve(dirname(file), id)) : require(id);
    }, dev, { ...console, debug: (...args) => logs.push(args) });
    return mod.exports;
  }
  const originalMap = load('components/nearby-facilities-map');
  stubs['@/components/nearby-facilities-map'] = { ...originalMap, NearbyFacilitiesMap: nativeMap
    ? props => ({type:'FacilitiesMap',props:{...props,children:{type:originalMap.NearbyFacilitiesMap,props}}}) : 'FacilitiesMap' };
  if (getDatabase) {
    stubs['@/database'] = { getDatabase };
    delete stubs['@/facility-favorite-hooks'];
    delete stubs['@/components/facility-selection-card'];
    const cards = load('components/facility-selection-card');
    stubs['@/components/facility-selection-card'] = { ...cards,
      FacilitySelectionCard: props => ({ type: 'FacilitySelectionCard', props: { ...props, children: { type: cards.FacilitySelectionCard, props } } }) };
  }
  function expand(node, path = '0') {
    if (Array.isArray(node)) return node.map((item, i) => expand(item, path + '.' + (item?.key ?? i)));
    if (!node?.props) return node;
    if (typeof node.type === 'function') {
      const id = path + ':' + node.type.name;
      const previous = current, oldCursor = cursor;
      current = contexts.get(id) ?? { slots: [] }; contexts.set(id, current); cursor = 0;
      const result = expand(node.type(node.props), id);
      current = previous; cursor = oldCursor; return result;
    }
    return { ...node, props: { ...node.props, children: expand(node.props.children, path + '.children') } };
  }
  function render() {
    if (!mounted) return;
    let rounds = 0;
    do {
      dirty = false;
      tree = expand({ type: rootComponent, props: rootProps });
      for (const context of contexts.values()) for (const slot of context.slots) if (slot?.effect) {
        const effect = slot.effect; slot.effect = undefined; slot.cleanup?.(); slot.cleanup = effect();
      }
      assert.ok(++rounds < 30, 'Render/effect feedback loop');
    } while (dirty);
    return tree;
  }
  async function settle() { for (let i = 0; i < 40; i++) { await Promise.resolve(); render(); } }
  function mount(component = load('app/(tabs)/nearby').default, props = {}) { rootComponent = component; rootProps = props; mounted = true; render(); }
  function unmount() { for (const context of contexts.values()) for (const slot of context.slots) slot?.cleanup?.(); mounted = false; }
  t.after(async () => { unmount(); requests.forEach(request => request.reject(Error('test cleanup'))); await settle(); });
  return { native: stubs['expo-location'], load, calls, requests, logs, cameras, pushes, mount, settle, unmount,
    tree: () => { render(); return tree; }, nodes: () => nodes(render()),
    labels: () => load('i18n').messages[locale], map: () => nodes(render()).find(node => node.type === 'FacilitiesMap')?.props,
    press(label) { const action = nodes(render()).find(node => node.type === 'Pressable' && (node.props.accessibilityLabel === label || text(node).includes(label))); assert.ok(action, label); action.props.onPress(); render(); },
    fix(i, point = { latitude: 22.45, longitude: 114.00 }, accuracy = 20) { requests[i].resolve({ timestamp: Date.now(), coords: { ...point, accuracy } }); },
    focus(value) { focused = value; render(); }, state(value) { appState.currentState = value; [...listeners].forEach(fn => fn(value)); render(); },
    leaveTab() { activeTab = 'index'; focused = false; render(); },
    enterTab(next = {}) { params = { ...params, ...next }; activeTab = 'nearby'; focused = true; render(); },
    params(next) { params = { ...params, ...next }; render(); },
    parameters: () => params,
    recent(value) { recent = value; }, permission(value) { permission = value; }, services(value) { services = value; },
    prompt(value) { permissionReply = value; }, props(value) { rootProps = { ...rootProps, ...value }; render(); }, originalMap,
  };
}
module.exports = { environment, nodes, text, flatten, granted };
