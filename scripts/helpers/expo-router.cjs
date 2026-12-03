const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { dirname, join } = require('node:path');

const routerRoot = dirname(require.resolve('expo-router/package.json'));

// Execute the installed Router implementation in Node, stubbing only native service boundaries.
// Keep URL parsing, state seeding, destination resolution and reducers from the actual SDK.
function createRouterLoader(boundaries = {}) {
  const native = {
    expo: { Platform: { OS: 'ios' } },
    'react-native': { Platform: { OS: 'ios' }, useColorScheme: () => 'light' },
    'expo-constants': { expoConfig: {} },
    ...boundaries,
  };
  const cache = new Map();
  function load(path) {
    const file = require.resolve(join(routerRoot, 'build', path));
    if (cache.has(file)) return cache.get(file).exports;
    const mod = { exports: {} };
    cache.set(file, mod);
    const localRequire = createRequire(file);
    new Function('module', 'exports', 'require', readFileSync(file, 'utf8'))(mod, mod.exports, (id) => {
      if (Object.hasOwn(native, id)) return native[id];
      if (id.startsWith('.')) {
        const resolved = localRequire.resolve(id);
        if (resolved.startsWith(join(routerRoot, 'build') + '/')) {
          return load(resolved.slice(join(routerRoot, 'build').length + 1));
        }
      }
      return localRequire(id);
    });
    return mod.exports;
  }
  return load;
}

function createStackHarness(context, options) {
  const load = createRouterLoader();
  const { getRoutes } = load('getRoutes');
  const routeNode = { ...getRoutes(context), initialRouteName: options.initialRouteName };
  const { createSeededNavigationState } = load('global-state/createSeededNavigationState');
  const { resolveNavigationDestination } = load('global-state/resolveNavigationDestination');
  const { StackRouter } = load('react-navigation/routers/StackRouter');
  const { isActionHandled } = load('react-navigation/routers/utils');
  const router = StackRouter(options);
  const reduceResult = (state, action, config) => router.getStateForAction(state, action, config);
  return {
    seed(parsed) { return createSeededNavigationState(parsed, routeNode, 'sdk58-test'); },
    reduce(state, action, config) {
      const result = reduceResult(state, action, config);
      assert.ok(isActionHandled(result), 'Router must handle ' + action.type);
      return result.state;
    },
    action(targetState, navigationState, type, config) {
      return resolveNavigationDestination({
        targetState, navigationState, routeNode,
        registry: new Map([[navigationState.key, { reduce: (state, action) => reduceResult(state, action, config) }]]),
        action: { type, payload: {} },
      });
    },
  };
}

module.exports = { createRouterLoader, createStackHarness };
