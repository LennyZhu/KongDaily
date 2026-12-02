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
test('ETA preview requires both explicit opt-ins and cannot enable production or polling', () => {
  for(const dev of [false,true]) for(const env of ['development','production']) for(const staticFlag of ['0','1']) for(const etaFlag of ['0','1']) {
    const m={exports:{}};
    new Function('module','exports','__DEV__','process',code)(m,m.exports,dev,{env:{NODE_ENV:env,EXPO_PUBLIC_TRAM_PREVIEW:staticFlag,EXPO_PUBLIC_TRAM_ETA_PREVIEW:etaFlag}});
    assert.equal(m.exports.tramEtaPreviewEnabled,dev&&env!=='production'&&staticFlag==='1'&&etaFlag==='1');
    assert.equal(m.exports.tramPreviewCapabilities.automaticEta,false);
  }
});
test('production singleton rejects requests with both preview flags accidentally set', async()=>{
  const m={exports:{}};
  new Function('module','exports','__DEV__','process',code)(m,m.exports,false,{env:{NODE_ENV:'production',EXPO_PUBLIC_TRAM_PREVIEW:'1',EXPO_PUBLIC_TRAM_ETA_PREVIEW:'1'}});
  const singleton=ts.transpileModule(readFileSync(join(__dirname,'../src/tram-eta.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  const e={};let enabled,called=0;
  new Function('exports','require',singleton)(e,id=>id==='@/tram-feature'?m.exports:id==='@/tram-eta-mapping'?{tramEtaTargets:()=>{called++;return[];}}:{createTramEtaClient:options=>{enabled=options.enabled;return{read:()=>enabled?options.isAllowed({}):'disabled'};}});
  assert.equal(await e.tramEtaClient.read({}), 'disabled');assert.equal(called,0);
});
