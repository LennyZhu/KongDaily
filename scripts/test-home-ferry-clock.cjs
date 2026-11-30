const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

test('Home ferry clock updates on the shared interval, foreground and pull refresh', () => {
  const file = join(__dirname, '../src/home-ferry-clock.ts');
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} };
  let focus;
  let appStateListener;
  let refresh;
  let now = 1000;
  let value;
  const timers = new Set();
  const dependencies = {
    'expo-router': { useFocusEffect: (effect) => { focus = effect; } },
    react: {
      useState: (initialize) => [value ??= initialize(), (next) => { value = next; }],
      useCallback: (callback) => callback,
    },
    'react-native': { AppState: { currentState: 'active', addEventListener: (_event, listener) => {
      appStateListener = listener;
      return { remove: () => { appStateListener = undefined; } };
    } } },
    '@/home-eta-refresh': { useHomeEtaRegistration: (register, callback) => { refresh = register ? callback : undefined; } },
  };
  new Function('exports', 'require', 'Date', 'setInterval', 'clearInterval', outputText)(
    module.exports, (id) => dependencies[id], { now: () => now },
    (callback) => { timers.add(callback); return callback; }, (callback) => timers.delete(callback),
  );
  const { useHomeFerryClock } = module.exports;
  const register = () => {};
  useHomeFerryClock(false, register);
  assert.equal(focus(), undefined);
  assert.equal(refresh, undefined);
  assert.equal(timers.size, 0);
  useHomeFerryClock(true, register);
  const blur = focus();
  assert.equal(timers.size, 1);
  now = 2000;
  assert.equal(refresh(), undefined, 'Pull recomputes synchronously without waiting for a network request');
  assert.equal(value, 2000);
  now = 3000;
  [...timers][0]();
  assert.equal(value, 3000);
  appStateListener('background');
  assert.equal(timers.size, 0);
  now = 4000;
  appStateListener('active');
  assert.equal(value, 4000);
  assert.equal(timers.size, 1);
  blur();
  assert.equal(timers.size, 0);
  assert.equal(appStateListener, undefined);
});
