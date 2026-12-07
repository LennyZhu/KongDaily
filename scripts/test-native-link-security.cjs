const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { createRouterLoader } = require('./helpers/expo-router.cjs');
const ts = require('typescript');

const src = join(__dirname, '../src');
const routerRequire = createRequire(require.resolve('expo-router/package.json'));
const appDir = join(src, 'app');

function load(code, requireModule) {
  const mod = { exports: {} };
  new Function('exports', 'require', 'module', code)(mod.exports, requireModule, mod);
  return mod.exports;
}

function loadApp(file, requireModule = require) {
  const { outputText } = ts.transpileModule(readFileSync(join(src, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  return load(outputText, requireModule);
}

const nativeIntent = loadApp('app/+native-intent.tsx');
const { readEtaTarget } = loadApp('bus-eta.ts', (id) => {
  // The ETA identity reader is pure. This test has no bus network or SQLite.
  assert.ok(['@/bus-data', '@/bus-routes', '@/bus-service-mapping', '@/mtr-bus-eta'].includes(id), id);
  return {};
});
const nativeModules = new Map([
  ['react-native', { Platform: { OS: 'ios' } }],
  ['expo-modules-core', { Platform: { OS: 'ios' } }],
]);

let receiveURL;
const linkingRequire = createRequire(require.resolve('expo-linking/package.json'));
const launchURL = load(ts.transpileModule(
  readFileSync(linkingRequire.resolve('./build/devLaunchURL'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, require);
nativeModules.set('expo-linking', {
  ...launchURL,
  addEventListener(event, callback) {
    assert.equal(event, 'url');
    receiveURL = callback;
    return { remove() { receiveURL = undefined; } };
  },
});

// Run the installed Expo routing code with only the native event boundary stubbed.
const routerModule = createRouterLoader(Object.fromEntries(nativeModules));

const context = Object.assign((key) =>
  key === './+native-intent.tsx' ? nativeIntent : { default() {} }, {
  keys: () => readdirSync(appDir, { recursive: true })
    .filter((file) => file.endsWith('.tsx')).map((file) => './' + file),
});
const routes = routerRequire('./build/getRoutes').getRoutes(context);
const linkingFor = (url) => routerModule('getLinkingConfig')
  .getLinkingConfig(routes, context, { serverUrl: url });
const { findFocusedRoute } = routerRequire('./build/fork/findFocusedRoute');
const scheme = 'kongdaily:///';
const stop = 'bus/eta?source=kmbLwb&number=268X&direction=inbound&serviceType=1&stopId=5A6B7C8D9E0F1234&stopSeq=2';
const normalURL = scheme + stop;
const localeURL = scheme + 'search?q=' + encodeURIComponent('香港 Hong Kong') + '&filter=stop&filter=park';
const repeatedURL = scheme + 'search?q=%252F&literal=%25';
const malformedURLs = ['%', '%ZZ', '%E0%A4'].map((query) => scheme + 'search?q=' + query);
const base = scheme + 'search?q=';
const atLimitURL = base + 'a'.repeat(8192 - base.length);
const overLimitURL = atLimitURL + 'a';
const unknownURL = scheme + 'missing-release-test-screen';

for (const url of [normalURL, localeURL, repeatedURL, unknownURL, atLimitURL]) {
  assert.equal(linkingFor(url).getInitialURL(), url);
}
for (const url of [...malformedURLs, overLimitURL]) {
  assert.equal(linkingFor(url).getInitialURL(), null);
}

const linking = linkingFor(normalURL);
const { extractExpoPathFromURL } = routerModule('fork/extractPathFromURL');
const routeFor = (url) => findFocusedRoute(linking.getStateFromPath(extractExpoPathFromURL(linking.prefixes, url), linking.config));
const eta = routeFor(normalURL);
assert.equal(eta.name, 'bus/eta');
assert.deepEqual(readEtaTarget(eta.params), {
  source: 'kmbLwb', number: '268X', stopId: '5A6B7C8D9E0F1234',
  stopSeq: 2, direction: 'inbound', serviceType: '1',
});
assert.equal(readEtaTarget(routeFor(normalURL + '&direction=outbound').params), undefined);
assert.equal(readEtaTarget(routeFor(normalURL.replace('stopSeq=2', 'stopSeq=0')).params), undefined);
assert.equal(readEtaTarget(routeFor(normalURL.replace('source=kmbLwb', 'source=unknown')).params), undefined);
assert.equal(routeFor(localeURL).params.q, '香港 Hong Kong');
assert.deepEqual(routeFor(localeURL).params.filter, ['stop', 'park']);
assert.equal(routeFor(unknownURL).name, '+not-found');

// SDK 58 removed query-string/decode-uri-component. Verify single decoding through its
// installed URL parser instead of preserving the retired SDK 57 import adapter.
assert.throws(() => routerRequire.resolve('query-string'), { code: 'MODULE_NOT_FOUND' });
assert.throws(() => routerRequire.resolve('decode-uri-component'), { code: 'MODULE_NOT_FOUND' });
const parseQuery = (query) => findFocusedRoute(linking.getStateFromPath('search?' + query, linking.config)).params;
assert.equal(parseQuery('q=' + encodeURIComponent('香港 & Hong Kong')).q, '香港 & Hong Kong');
assert.equal(parseQuery(new URL(repeatedURL).search.slice(1)).q, '%2F');
assert.equal(parseQuery(new URL(repeatedURL).search.slice(1)).literal, '%');

async function verifyForeground() {
  const received = [];
  const dispose = linking.subscribe((url) => received.push(url));
  for (const url of [normalURL, ...malformedURLs, overLimitURL, repeatedURL]) await receiveURL({ url });
  assert.deepEqual(received, [normalURL, repeatedURL]);
  dispose();
  assert.equal(receiveURL, undefined);
}
verifyForeground().then(() => {
  console.log('Native link security passed: cold and foreground inputs, routing, ETA identity and SDK 58 URL decoding.');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
