const assert = require('node:assert/strict');
const { readFileSync, mkdtempSync, rmSync } = require('node:fs');
const { createRequire } = require('node:module');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const ts = require('typescript');

function compile(file, requireModule) {
  const mod = { exports: {} };
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } });
  new Function('module', 'exports', 'require', outputText)(mod, mod.exports, requireModule);
  return mod.exports;
}
const modules = new Map();
function load(name) {
  if (!modules.has(name)) modules.set(name, compile(join(__dirname, '../src', name + '.ts'),
    (id) => id.startsWith('@/') ? load(id.slice(2)) : id.startsWith('../assets/') ? require(join(__dirname, id)) : require(id)));
  return modules.get(name);
}
const { createSearchHistoryStore, searchHistoryKey } = load('search-history');

// Execute the installed Expo SQLite KV implementation, with its actual SQL and functional
// transaction update, against temporary real SQLite files instead of a device database.
function sqliteHarness(t) {
  const scratch = mkdtempSync(join(tmpdir(), 'kongdaily-search-history-'));
  const sdkRequire = createRequire(require.resolve('expo-sqlite/package.json'));
  const sdkRoot = dirname(require.resolve('expo-sqlite/package.json'));
  const connections = new Set();
  let openCount = 0;
  let rollback = false;
  let clock = 1000;
  async function openDatabaseAsync(name) {
    assert.equal(name, 'global-search-history.db');
    openCount++;
    const db = new DatabaseSync(join(scratch, name));
    connections.add(db);
    let queue = Promise.resolve();
    const sql = {
      async getFirstAsync(query, ...params) { return db.prepare(query).get(...params) ?? null; },
      async execAsync(query) { db.exec(query); },
      async runAsync(query, ...params) {
        const result = db.prepare(query).run(...params);
        if (rollback && query.startsWith('INSERT INTO storage')) throw Error('Injected disk failure after write');
        return result;
      },
    };
    const transaction = (callback) => {
      const task = queue.then(async () => {
        db.exec('BEGIN IMMEDIATE');
        try { await callback(sql); db.exec('COMMIT'); }
        catch (error) { db.exec('ROLLBACK'); throw error; }
      });
      queue = task.catch(() => {});
      return task;
    };
    return { ...sql, withTransactionAsync: transaction, withExclusiveTransactionAsync: transaction,
      async closeAsync() { connections.delete(db); db.close(); } };
  }
  const { SQLiteStorage } = compile(join(sdkRoot, 'build/Storage.js'), (id) => {
    if (id === './index') return { openDatabaseAsync };
    if (id === './paramUtils') return compile(join(sdkRoot, 'build/paramUtils.js'), sdkRequire);
    return sdkRequire(id);
  });
  const storage = new SQLiteStorage('global-search-history.db');
  const make = () => createSearchHistoryStore({ storage, now: () => clock });
  const store = make();
  t.after(() => { for (const db of connections) db.close(); rmSync(scratch, { recursive: true, force: true }); });
  return { store, make, storage, opens: () => openCount, at: (time) => { clock = time; },
    failWrite: (value) => { rollback = value; },
    raw: () => storage.getItem('global-search-history:v1'),
  };
}

test('History is lazy, first use is empty, and empty submissions do not write', async (t) => {
  const h = sqliteHarness(t);
  assert.equal(h.opens(), 0);
  assert.equal(await h.store.remember(' \n\t '), true);
  assert.equal(h.opens(), 0);
  assert.equal(await h.store.load(), true);
  assert.deepEqual(h.store.getSnapshot().items, []);
  assert.equal(await h.raw(), null);
});

test('Complete trimmed input, actual display text, latest time and most-recent order persist', async (t) => {
  const h = sqliteHarness(t);
  await h.store.remember('  天水围  ');
  h.at(2000); await h.store.remember('B2');
  h.at(3000); await h.store.remember('天水圍');
  assert.deepEqual(h.store.getSnapshot().items.map(({ query, lastUsedAt }) => [query, lastUsedAt]), [['天水圍', 3000], ['B2', 2000]]);
  h.at(4000); await h.store.remember('天水围');
  assert.equal(h.store.getSnapshot().items[0].query, '天水围', 'Keep the latest user spelling');
  await h.storage.close();
  const restarted = h.make();
  await restarted.load();
  assert.deepEqual(restarted.getSnapshot().items, h.store.getSnapshot().items);
  assert.equal(h.opens(), 2, 'A real closed SQLite database was reopened');
});

test('Shared Chinese and English normalization deduplicates safe equivalents and mixed input', () => {
  for (const [simple, traditional] of [
    ['天水围', '天水圍'], ['洪水桥', '洪水橋'], ['深圳湾口岸', '深圳灣口岸'],
    ['乌溪沙', '烏溪沙'], ['铜锣湾', '銅鑼灣'], ['宠物公园', '寵物公園'], ['龙脊', '龍脊'],
    ['铜鑼湾', '銅鑼灣'], ['  HONG  KONG ', 'hong kong'], ['Ｂ２', 'b2'],
  ]) assert.equal(searchHistoryKey(simple), searchHistoryKey(traditional), simple);
  for (const [left, right] of [['B2', 'B2A'], ['B2', 'B 2'], ['B2', 'B-2'], ['614', '614P'], ['發', '髮'], ['發', '发'], ['A/B', 'AB'],
    ['余記', '餘記'], ['斗門', '鬥門'], ['茶几', '茶幾'], ['松園', '鬆園']]) {
    assert.notEqual(searchHistoryKey(left), searchHistoryKey(right), left + ' vs ' + right);
  }
});

test('Offline ambiguity guard is reproducible from the same-version original OpenCC multi-value dictionary', async (t) => {
  execFileSync(process.execPath, [join(__dirname, 'build-search-history-ambiguities.cjs'), '--check']);
  const h = sqliteHarness(t);
  for (const query of ['余記', '餘記', '斗門', '鬥門', '茶几', '茶幾']) await h.store.remember(query);
  assert.equal(h.store.getSnapshot().items.length, 6);
});

test('Thirty-entry eviction and concurrent same-millisecond submissions keep stable recent order', async (t) => {
  const h = sqliteHarness(t);
  await Promise.all(Array.from({ length: 70 }, (_, i) => h.store.remember('Route ' + i)));
  assert.equal(h.store.getSnapshot().items.length, 30);
  assert.deepEqual(h.store.getSnapshot().items.map(({ query }) => query), Array.from({ length: 30 }, (_, i) => 'Route ' + (69 - i)));
  await h.store.load();
  assert.equal(h.store.getSnapshot().items[0].query, 'Route 69');
});

test('Rapid aliases and independent consumers use atomic KV updates without duplicates or lost records', async (t) => {
  const h = sqliteHarness(t);
  const other = h.make();
  await Promise.all([
    ...Array.from({ length: 15 }, () => h.store.remember('天水围')),
    ...Array.from({ length: 15 }, () => other.remember('天水圍')),
    h.store.remember('B2'), other.remember('614P'),
  ]);
  await h.store.load();
  assert.equal(h.store.getSnapshot().items.length, 3);
  assert.equal(new Set(h.store.getSnapshot().items.map(({ key }) => key)).size, 3);
});

test('Single removal and clear survive restart, while unrelated local storage is untouched', async (t) => {
  const h = sqliteHarness(t);
  await h.storage.setItem('unrelated-setting', 'unchanged');
  await h.store.remember('洪水橋'); await h.store.remember('B2');
  await h.store.remove(searchHistoryKey('洪水桥'));
  assert.deepEqual(h.store.getSnapshot().items.map(({ query }) => query), ['B2']);
  await h.store.clear();
  assert.deepEqual(h.store.getSnapshot().items, []);
  await h.storage.close();
  const restarted = h.make(); await restarted.load();
  assert.deepEqual(restarted.getSnapshot().items, []);
  assert.equal(await h.storage.getItem('unrelated-setting'), 'unchanged');
});

test('A queued clear wins over preceding saves and slow reads; focus reload cannot resurrect history', async (t) => {
  const h = sqliteHarness(t);
  await Promise.all([h.store.remember('B2'), h.store.load(), h.store.remember('天水围'), h.store.clear()]);
  await h.store.load();
  assert.deepEqual(h.store.getSnapshot().items, []);
  assert.deepEqual(JSON.parse(await h.raw()).items, []);
});

test('Failed SQLite transaction rolls back, retains visible state and allows the next write to recover', async (t) => {
  const h = sqliteHarness(t);
  await h.store.remember('B2');
  const previous = await h.raw();
  h.failWrite(true);
  assert.equal(await h.store.remember('天水围'), false);
  assert.equal(await h.raw(), previous);
  assert.deepEqual(h.store.getSnapshot().items.map(({ query }) => query), ['B2']);
  assert.equal(h.store.getSnapshot().status, 'error');
  h.failWrite(false);
  assert.equal(await h.store.remember('天水围'), true);
  assert.equal(h.store.getSnapshot().items.length, 2);
});

test('Invalid and unknown storage formats are not silently replaced by a new search', async (t) => {
  const h = sqliteHarness(t);
  for (const raw of ['{broken', '{"version":2,"items":[]}', '{"version":1,"items":[{"query":"B2","lastUsedAt":null}]}']) {
    await h.storage.setItem('global-search-history:v1', raw);
    assert.equal(await h.store.load(), false);
    assert.equal(await h.store.remember('B2'), false);
    assert.equal(await h.raw(), raw);
  }
  assert.equal(await h.store.clear(), true, 'Explicit clear can recover only this history key');
});

test('Snapshots are immutable and persist only keyword identity and usage time, without navigation intent', async (t) => {
  const h = sqliteHarness(t);
  const query = '很長的完整關鍵字 ' + 'English keyword '.repeat(5);
  await h.store.remember(query);
  const { items } = h.store.getSnapshot();
  assert.equal(items[0].query, query.trim());
  assert.ok(Object.isFrozen(items) && Object.isFrozen(items[0]));
  assert.throws(() => items.push({}));
  const payload = JSON.parse(await h.raw());
  assert.deepEqual(Object.keys(payload), ['version', 'items']);
  assert.deepEqual(Object.keys(payload.items[0]).sort(), ['key', 'lastUsedAt', 'query']);
  const source = readFileSync(join(__dirname, '../src/database.ts'), 'utf8');
  assert.match(source, /const schemaVersion = 17;/);
});
