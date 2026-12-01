const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');
const code = ts.transpileModule(readFileSync(join(__dirname,'../src/tram-feature.ts'),'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
test('tram preview requires development bundle, non-production environment and explicit opt-in', () => {
  for (const dev of [false, true]) for (const nodeEnv of ['production','development',undefined]) for (const value of [undefined,'0','1']) {
    const module = { exports: {} };
    new Function('module','exports','__DEV__','process',code)(module,module.exports,dev,
      { env: { NODE_ENV:nodeEnv, EXPO_PUBLIC_TRAM_PREVIEW:value } });
    assert.equal(module.exports.tramFeatureEnabled, dev && nodeEnv !== 'production' && value === '1');
  }
  const module = { exports: {} };
  new Function('module','exports','process',code)(module,module.exports,{env:{NODE_ENV:'development',EXPO_PUBLIC_TRAM_PREVIEW:'1'}});
  assert.equal(module.exports.tramFeatureEnabled,false);
});
