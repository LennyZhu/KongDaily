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
      useRef: (value) => ({ current: value }),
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

test('Home ferry timetable updates join pull completion and only run on focus, resume or HK day change', async () => {
  const file=join(__dirname,'../src/home-ferry-clock.ts');
  const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  let focus, listener, pull, timer, resolve, time=Date.parse('2026-12-06T23:59:59+08:00');
  const modes=[];
  const dependencies={
    'expo-router':{useFocusEffect:fn=>{focus=fn;}},
    react:{useRef:value=>({current:value}),useState:fn=>[fn(),()=>{}],useCallback:fn=>fn},
    'react-native':{AppState:{currentState:'active',addEventListener:(_type,fn)=>{listener=fn;return{remove:()=>{listener=undefined;}};}}},
    '@/home-eta-refresh':{useHomeEtaRegistration:(_register,fn)=>{pull=fn;}},
  };
  const module={exports:{}};
  new Function('exports','require','Date','setInterval','clearInterval',code)(module.exports,id=>dependencies[id],
    {now:()=>time},fn=>{timer=fn;return fn;},()=>{timer=undefined;});
  module.exports.useHomeFerryClock(true,()=>{},manual=>{modes.push(manual);return manual?new Promise(done=>{resolve=done;}):Promise.resolve();});
  const blur=focus();assert.deepEqual(modes,[false]);
  let settled=false;const cycle=pull().then(()=>{settled=true;});await Promise.resolve();assert.equal(settled,false);
  resolve();await cycle;assert.deepEqual(modes,[false,true]);
  timer();assert.equal(modes.length,2,'clock ticks do not poll the CSV');
  time+=2000;timer();assert.deepEqual(modes,[false,true,false],'HK midnight checks expiry once');
  timer();assert.equal(modes.length,3);
  listener('background');assert.equal(timer,undefined);
  listener('active');assert.deepEqual(modes,[false,true,false,false]);
  blur();assert.equal(timer,undefined);assert.equal(listener,undefined);
});
