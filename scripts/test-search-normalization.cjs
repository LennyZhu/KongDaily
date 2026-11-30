const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

function normalization() {
  let loads = 0;
  let conversions = 0;
  const module = { exports: {} };
  const filename = join(__dirname, '../src/search-normalization.ts');
  const code = ts.transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText;
  new Function('module', 'exports', 'require', code)(module, module.exports, (id) => {
    assert.equal(id, 'opencc-js/t2cn');
    loads++;
    const actual = require(id);
    return { Converter(options) {
      const convert = actual.Converter(options);
      return (text) => { conversions++; return convert(text); };
    } };
  });
  return { ...module.exports, counts: () => ({ loads, conversions }) };
}

test('offline OpenCC matching handles script mixtures, Hong Kong variants and partial Chinese names', () => {
  const { foldSearchText: fold, indexSearchFields: index, searchQuery: query, rankSearchFields: rank } = normalization();
  for (const [simplified, traditional] of [
    ['天水围', '天水圍'], ['洪水桥', '洪水橋'], ['深圳湾口岸', '深圳灣口岸'], ['乌溪沙', '烏溪沙'],
    ['铜锣湾', '銅鑼灣'], ['宠物公园', '寵物公園'], ['龙脊', '龍脊'],
    ['台', '臺'], ['里面', '裏面'], ['裡面', '裏面'], ['港岛线', '港島綫'], ['公衆', '公眾'],
  ]) {
    assert.equal(fold(simplified), fold(traditional), `${simplified}/${traditional}`);
    const fields = index([traditional]);
    assert.notEqual(rank(fields, query(simplified)), undefined);
    assert.equal(rank(fields, query(traditional)), 0);
  }
  const mixed = index(['天水圍公園', 'Tin Shui Wai Park']);
  assert.equal(rank(mixed, query('天水围公園')), 1);
  assert.equal(rank(mixed, query('水围')), 3);
  assert.equal(rank(mixed, query('Tin Shui')), 2);
  assert.equal(rank(mixed, query('  TIN　SHUI   WAI PARK ')), 0);
  assert.equal(rank(mixed, query('typo unrelated')), undefined);
});

test('ambiguous script folds preserve raw-exact priority and distinct stable record identities', () => {
  const { indexSearchFields: index, searchQuery: query, rankSearchFields: rank } = normalization();
  const records = [['hair', '髮'], ['develop', '發'], ['simplified', '发'], ['prefix', '髮型'], ['partial', '理髮店']]
    .map(([id, name]) => ({ id, ...index([name, name]) }));
  const matches = (input) => records.map((record) => ({ id: record.id, rank: rank(record, query(input)) }))
    .filter(({ rank }) => rank !== undefined).sort((a, b) => a.rank - b.rank);
  assert.deepEqual(matches('发').map(({ id }) => id), ['simplified', 'hair', 'develop', 'prefix', 'partial']);
  assert.equal(matches('髮')[0].id, 'hair');
  assert.equal(matches('發')[0].id, 'develop');
  assert.equal(new Set(matches('发').map(({ id }) => id)).size, 5, 'Colliding forms never become record keys');
  assert.equal(rank(index(['同名車站']), query('同名车站')), 1);
  assert.equal(rank(index(['同名车站']), query('同名車站')), 1, 'Both directions use the same matching form');
});

test('Chinese dictionary and dataset forms are lazy, cached, bounded and rebuilt for replaced index entries', () => {
  const m = normalization();
  const { indexSearchFields: index, searchQuery: query, rankSearchFields: rank } = m;
  const records = Array.from({ length: 1500 }, (_, i) => index([`第${i}號車站`, `Station ${i}`], [`新界第${i}區`]));
  assert.deepEqual(m.counts(), { loads: 0, conversions: 0 });
  records.forEach((entry) => rank(entry, query('STATION')));
  assert.deepEqual(m.counts(), { loads: 0, conversions: 0 }, 'English queries do not load conversion dictionaries');
  records.forEach((entry) => rank(entry, query('车站')));
  assert.equal(m.counts().loads, 1);
  const cold = m.counts().conversions;
  for (let i = 0; i < 10; i++) records.forEach((entry) => rank(entry, query('车站')));
  assert.equal(m.counts().conversions, cold, 'Warm keystrokes do not reconvert 1500 records');
  records.forEach((entry) => rank(entry, query('新界')));
  assert.ok(m.counts().conversions <= cold + 1, 'Another query reuses the same prepared dataset');
  const changed = index(['新站橋']);
  assert.equal(rank(changed, query('新站桥')), 1);
  const older = index(['舊站圍']);
  assert.equal(rank(older, query('新站桥')), undefined);
  const first = query('First query');
  for (let i = 0; i < 200; i++) query(`Other query ${i}`);
  assert.notEqual(query('First query'), first, 'The input-query cache is bounded');
  const immutable = index(['天水圍']);
  assert.ok(Object.isFrozen(immutable) && Object.isFrozen(immutable.names));
});

test('existing official online place search keeps its raw query; local script folding does not promise server recall', async () => {
  const { createRequire } = require('node:module');
  const { dirname, resolve } = require('node:path');
  const modules = new Map();
  function load(name) {
    if (modules.has(name)) return modules.get(name).exports;
    const file = join(__dirname, '../src', name + '.ts');
    const module = { exports: {} };
    modules.set(name, module);
    const local = createRequire(file);
    new Function('module', 'exports', 'require', ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
    } }).outputText)(module, module.exports, (id) => id === '@/database' ? { getDatabase() { throw new Error('Place lookup must not access SQLite'); } }
      : id.startsWith('@/') ? load(id.slice(2))
      : id.startsWith('.') ? local(resolve(dirname(file), id)) : local(id));
    return module.exports;
  }
  const places = load('landsd-location-search');
  const oldFetch = global.fetch;
  const calls = [];
  try {
    global.fetch = async (url) => {
      calls.push(url);
      return new Response('[]', { status: 200 }); // Offline fixed response, not a claim about the live provider.
    };
    assert.equal(places.normalizePlaceQuery(' 铜锣湾 '), '铜锣湾');
    assert.deepEqual((await places.searchLandsd(' 铜锣湾 ', new AbortController().signal)).places, []);
    assert.equal(calls.length, 1);
    assert.equal(new URL(calls[0]).hostname, 'www.map.gov.hk');
    assert.equal(new URL(calls[0]).searchParams.get('q'), '铜锣湾');
    const cancelled = new AbortController();
    cancelled.abort();
    await assert.rejects(places.searchLandsd('洪水桥', cancelled.signal), /Cancelled/);
    assert.equal(calls.length, 1);
  } finally { global.fetch = oldFetch; }
});
