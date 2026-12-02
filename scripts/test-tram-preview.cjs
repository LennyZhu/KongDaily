const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');
const code = ts.transpileModule(readFileSync(join(__dirname,'../src/tram-feature.ts'),'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
test('static tram is enabled in production and development regardless of legacy preview values', () => {
  for (const dev of [false, true]) for (const nodeEnv of ['production','development',undefined]) for (const value of [undefined,'0','1']) {
    const module = { exports: {} };
    new Function('module','exports','__DEV__','process',code)(module,module.exports,dev,
      { env: { NODE_ENV:nodeEnv, EXPO_PUBLIC_TRAM_PREVIEW:value } });
    assert.equal(module.exports.tramFeatureEnabled, true);
  }
  const module = { exports: {} };
  new Function('module','exports','process',code)(module,module.exports,{env:{NODE_ENV:'development',EXPO_PUBLIC_TRAM_PREVIEW:'1'}});
  assert.equal(module.exports.tramFeatureEnabled,true);
});
test('ETA and polling default to enabled without previews in development and production', () => {
  for (const dev of [false, true]) for (const env of ['development', 'production']) for (const value of [undefined, '0', '1']) {
    const module = { exports: {} };
    new Function('module', 'exports', '__DEV__', 'process', code)(module, module.exports, dev, {
      env: { NODE_ENV: env, EXPO_PUBLIC_TRAM_ETA_PREVIEW: value },
    });
    assert.equal(module.exports.tramEtaEnabled, true);
    assert.deepEqual(module.exports.tramFeatureCapabilities, { realtimeEta: true, automaticEta: true });
  }
});

test('independent ETA emergency switch preserves static tram and prevents the production client from fetching', async () => {
  const flags = { exports: {} };
  const disabledCode = code.replace(/tramRealtimeEnabled = true/, 'tramRealtimeEnabled = false');
  new Function('module', 'exports', disabledCode)(flags, flags.exports);
  assert.equal(flags.exports.tramFeatureEnabled, true);
  assert.equal(flags.exports.tramEtaEnabled, false);
  assert.deepEqual(flags.exports.tramFeatureCapabilities, { realtimeEta: false, automaticEta: false });
  const cache = new Map();
  function load(name) {
    if (cache.has(name)) return cache.get(name);
    const exported = {};
    cache.set(name, exported);
    const output = ts.transpileModule(readFileSync(join(__dirname, '../src/' + name + '.ts'), 'utf8'),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    new Function('exports', 'require', output)(exported, id => {
      assert.ok(id.startsWith('@/'));
      return load(id.slice(2));
    });
    return exported;
  }
  let requests = 0;
  const target = { key: 'hkt:stop:westbound:76W', locCode: '76W', direction: 'westbound', stopId: 99139 };
  const singleton = ts.transpileModule(readFileSync(join(__dirname, '../src/tram-eta.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exported = {};
  const clientFactory = load('tram-eta-client').createTramEtaClient;
  new Function('exports', 'require', singleton)(exported, id => {
    if (id === '@/tram-feature') return flags.exports;
    if (id === '@/tram-eta-mapping') return { tramEtaTargets: () => [target] };
    assert.equal(id, '@/tram-eta-client');
    return { createTramEtaClient: options => clientFactory({ ...options,
      request: async () => { requests++; throw Error('Unexpected production request'); },
    }) };
  });
  const client = exported.tramEtaClient;
  const result = await client.read(target);
  assert.equal(result.result.status, 'unavailable');
  assert.equal(result.result.reason, 'disabled');
  assert.equal(requests, 0);
});
