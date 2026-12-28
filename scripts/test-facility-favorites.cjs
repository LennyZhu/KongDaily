// Exercise the actual App repository and migration SQL against temporary SQLite files.
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { tmpdir } = require('node:os');
const { dirname, join, resolve } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const ts = require('typescript');

const root = resolve(__dirname, '..');
const scratch = mkdtempSync(join(tmpdir(), 'kongdaily-favorites-'));
const registryRelPath = '../assets/data/fehd-toilet-identity-registry.json';
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const sqlFromSource = [...readFileSync(join(root, 'src/database.ts'), 'utf8')
  .matchAll(/transaction\.execAsync\(`([^\x60]+)`\)/g)].map((match) => match[1]);
const digest = (data) => createHash('sha256').update(data).digest('hex');
const encodeIndex = (index) => JSON.stringify({ ...index, recordsSha256: digest(JSON.stringify(index.records,
  (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value)) });

function loadApp(file, { failAfterV8 = false, failAfterV9 = false, failAfterV10 = false, failAfterV11 = false, failAfterV12 = false, failAfterV13 = false, failAfterV14 = false, failAfterV15 = false, changeCatalog, registry, beforeQuery, stubs = {} } = {}) {
  const loaded = new Map();
  let connection;
  function databaseAdapter(db, afterExec) {
    return {
      async execAsync(sql) {
        db.exec(sql);
        afterExec?.(sql);
      },
      async getAllAsync(sql, ...params) {
        await beforeQuery?.(sql);
        return db.prepare(sql).all(...params);
      },
      async getFirstAsync(sql, ...params) {
        await beforeQuery?.(sql);
        return db.prepare(sql).get(...params) ?? null;
      },
      async runAsync(sql, ...params) {
        await beforeQuery?.(sql);
        return db.prepare(sql).run(...params);
      },
    };
  }
  async function openDatabaseAsync(name) {
    assert.equal(name, 'kongdaily.db');
    const db = connection = new DatabaseSync(file);
    return {
      ...databaseAdapter(db),
      async closeAsync() { db.close(); connection = undefined; },
      async withExclusiveTransactionAsync(callback) {
        db.exec('BEGIN IMMEDIATE');
        try {
          await callback(databaseAdapter(db, (sql) => {
            if (failAfterV8 && sql.includes('PRAGMA user_version = 8')) {
              failAfterV8 = false;
              throw new Error('Injected failure after v8 DDL');
            }
            if (failAfterV9 && sql.includes('PRAGMA user_version = 9')) {
              failAfterV9 = false;
              throw new Error('Injected failure after v9 DDL');
            }
            if (failAfterV10 && sql.includes('PRAGMA user_version = 10')) {
              throw new Error('Injected failure after v10 DDL');
            }
            if (failAfterV13 && sql.includes('PRAGMA user_version = 13')) {
              failAfterV13 = false; throw new Error('Injected failure after v13 DDL');
            }
            if (failAfterV15 && sql.includes('PRAGMA user_version = 15')) {
              failAfterV15 = false;
              throw new Error('Injected failure after v15 DDL');
            }
            if (failAfterV14 && sql.includes('PRAGMA user_version = 14')) {
              failAfterV14 = false;
              throw new Error('Injected failure after v14 DDL');
            }
            if (failAfterV12 && sql.includes('PRAGMA user_version = 12')) {
              failAfterV12 = false;
              throw new Error('Injected failure after v12 DDL');
            }
            if (failAfterV11 && sql.includes('PRAGMA user_version = 11')) {
              failAfterV11 = false;
              throw new Error('Injected failure after v11 DDL');
            }
          }));
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    };
  }
  function load(name) {
    if (loaded.has(name)) return loaded.get(name).exports;
    const testExports = {
      'app/(tabs)/nearby': 'FacilityListRow',
      'components/facility-selection-card': 'FacilitySummary',
      'components/home-favorite-tram': 'HomeTramArrivals',
      'app/(tabs)/saved': 'SavedBuses, SavedFacilities, SavedRailways, SavedMinibuses, TransportFavoriteActions',
      'app/light-rail/[kind]': 'LightRailStationServices, LightRailRouteStops',
      'app/mtr/[kind]': 'MtrLineStations',
      'app/bus/route': 'SelectedStopCard',
      'app/bus/eta': 'EtaDetails',
    }[name];
    const tsPath = join(root, 'src', name + '.ts');
    const filename = existsSync(tsPath) ? tsPath : tsPath + 'x';
    const module = { exports: {} };
    loaded.set(name, module);
    const source = readFileSync(filename, 'utf8') + (testExports ? `\nexport { ${testExports} };` : '');
    const script = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    new Function('module', 'exports', 'require', script)(module, module.exports, (id) => {
      if (id === 'expo-sqlite') return { openDatabaseAsync };
      if (id === 'expo-sqlite/kv-store') return { SQLiteStorage: class { async getItem() { return null; } async setItem() {} } };
      if (id === '@/components/home-transit-save') return { HomeTransitPinAction: () => null, useHomeTransitSave: () => ({ enabled: false, busy: false }) };
      if (id === registryRelPath && registry) return registry;
      if (id === '@/components/tab-swipe') return { TabSwipeRegion: 'TabSwipeRegion' };
      if (Object.hasOwn(stubs, id)) return stubs[id];
      if (id.startsWith('@/')) return load(id.slice(2));
      if (id.startsWith('.')) return json(resolve(dirname(filename), id));
      return require(id);
    });
    if (name === 'facilities' && changeCatalog) {
      module.exports.nearbyFacilities = changeCatalog(module.exports.nearbyFacilities);
    }
    return module.exports;
  }
  return { load, close() { connection?.close(); connection = undefined; } };
}

function legacyColumns(rows) {
  return rows.map((row) => {
    if ('mtr_reference_id' in row) { assert.equal(row.mtr_reference_id, null); assert.equal(row.mtr_line_ref, null); }
    const { direction_id, ferry_id, tram_id, mtr_reference_id, mtr_line_ref, ...old } = row;
    return Object.assign(Object.create(null), old);
  });
}

function version(db) {
  return db.prepare('PRAGMA user_version').get().user_version;
}

function elements(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) {
    const keys = node.filter((child) => child?.key != null).map((child) => child.key);
    assert.equal(new Set(keys).size, keys.length, `Duplicate sibling keys in rendered JSX: ${keys.join(', ')}`);
    return node.flatMap(elements);
  }
  if (node.type?.name === 'HomeTramArrivals') return [node, ...elements(node.type(node.props))];
  if (['HomeTransitCard', 'HomeTransitRow', 'HomeHkkf'].includes(node.type?.name)) return elements(node.type(node.props));
  return [node, ...elements(node.props?.children)];
}

function seedV7(file) {
  const db = new DatabaseSync(file);
  db.exec(sqlFromSource.slice(0, 7).join('\n'));
  db.exec(`
    INSERT INTO user_settings VALUES (1, 'en');
    INSERT INTO bus_route_cache VALUES ('nlb', 1, '{}');
    INSERT INTO bus_search_history VALUES ('B2', 'B2', NULL, 1);
    INSERT INTO bus_route_stop_cache VALUES ('route-key', 1, '{}');
    INSERT INTO bus_stop_cache VALUES ('citybus', '000123', 1, '{}');
    INSERT INTO nearby_bus_sources VALUES ('citybus', 'fixture', 1);
    INSERT INTO nearby_bus_stops VALUES ('citybus', '000123', '測試站', 'Test stop', '', '', 22.3, 114.1);
    INSERT INTO weather_cache VALUES ('fnd', 'en', 1, 2, '{}');
  `);
  assert.equal(version(db), 7);
  db.close();
}

function inspectV7Data(file) {
  const db = new DatabaseSync(file);
  try {
    const tables = db.prepare(`SELECT name, sql FROM sqlite_schema
      WHERE type IN ('table', 'trigger', 'index') AND sql IS NOT NULL
        AND name NOT IN ('facility_favorites', 'railway_favorites', 'home_transport_pins', 'remove_home_bus_pin', 'remove_home_railway_pin',
          'gmb_favorites', 'ferry_favorites', 'tram_favorites', 'remove_home_tram_pin', 'preserve_tram_identity', 'preserve_ferry_identity', 'remove_home_ferry_pin', 'home_pin_v11_orphans', 'remove_home_gmb_pin', 'require_home_pin_target',
          'require_home_pin_reinsert', 'preserve_pinned_bus_id', 'preserve_pinned_railway_identity', 'preserve_pinned_gmb_id') ORDER BY name`).all();
    return [tables, tables.filter(({ sql }) => sql.startsWith('CREATE TABLE')).map(({ name }) =>
      db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all())];
  } finally {
    db.close();
  }
}

// v16 deliberately rebuilds only source-constrained tables. Keep the historical
// rollback comparison exact and compare every legacy value after a successful upgrade.
function assertV7DataPreserved(file, before) {
  const after = inspectV7Data(file);
  const rebuilt = new Set(['bus_route_cache', 'bus_stop_cache', 'nearby_bus_sources', 'nearby_bus_stops', 'bus_favorites']);
  assert.deepEqual(after[0].map(({ name }) => name), before[0].map(({ name }) => name));
  for (let index = 0; index < after[0].length; index++) {
    const table = after[0][index];
    if (rebuilt.has(table.name)) {
      assert.match(table.sql, /'mtrBus'/);
      table.sql = before[0][index].sql;
    }
  }
  for (const rows of after[1]) for (const row of rows) {
    if ('mtr_reference_id' in row) {
      assert.equal(row.mtr_reference_id, null);
      assert.equal(row.mtr_line_ref, null);
      delete row.mtr_reference_id; delete row.mtr_line_ref;
    }
  }
  assert.deepEqual(after, before);
}

function toiletRegistryTests() {
  const registryPath = join(scratch, 'fehd-registry.json');
  const indexPath = join(scratch, 'fehd-index.json');
  const reviewPath = join(scratch, 'review.json');
  const initial = readFileSync(join(root, 'assets/data/fehd-toilet-identity-registry.json'), 'utf8');
  writeFileSync(registryPath, initial);
  const orig = JSON.parse(initial);
  const baseline = json(join(root, 'assets/data/fehd-toilets.json'));
  const old = baseline.records[0];
  const firstId = orig.records.find(({ officialRecordId }) => officialRecordId === old.officialId).stableFacilityId;
  const updatedOfficialId = '99000';
  const renamed = { ...old, officialId: updatedOfficialId, name: { 'zh-HK': '已核實新名稱', en: 'Reviewed name fixture' } };
  const reused = {
    ...old, name: { 'zh-HK': '測試新設施', en: 'New facility fixture' }, officialType: 'ap',
    coordinate: { ...old.coordinate, latitude: old.coordinate.latitude + 0.001 },
  };
  const stage = { ...baseline, snapshotDate: '2026-10-27', version: baseline.version + '-fixture',
    recordCount: baseline.recordCount + 1, records: [reused, renamed, ...baseline.records.slice(1)] };
  const cli = (...flags) => spawnSync('python3', [join(root, 'scripts/check-toilet-identities.py'), 'fehd',
    '--index', indexPath, '--registry', registryPath, '--apply', ...flags], { encoding: 'utf8' });
  function rejects(input, reason, ...flags) {
    writeFileSync(indexPath, input);
    const result = cli(...flags);
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, reason);
    assert.equal(readFileSync(registryPath, 'utf8'), initial);
  }
  const candidate = encodeIndex(stage);
  const movedCodeOnly = encodeIndex({ ...stage, recordCount: stage.recordCount - 1, records: stage.records.slice(1) });
  rejects(movedCodeOnly, /"missing":[\s\S]+"unreviewed"/);
  rejects(candidate, /"fields":[\s\S]+"coordinate"/);
  rejects(JSON.stringify({ ...stage, records: [{ ...reused, coordinate: { longitude: 3, latitude: 100 } }, ...stage.records.slice(1)] }),
    /Invalid Hong Kong WGS84/);
  rejects(JSON.stringify({ ...stage, records: [reused, { ...old }, ...stage.records.slice(2)] }), /Invalid or duplicate mapID/);
  rejects(JSON.stringify({ ...stage, records: stage.records.slice(1) }), /truncated/);
  rejects(JSON.stringify(stage), /records SHA-256 does not match/);

  const proof = { reason: 'Test fixture for an official renumber and repeat use of an old code.',
    evidenceUrl: 'https://www.fehd.gov.hk/english/map/fehd_map_e.xml' };
  const decisions = [{ ...proof, action: 'continue', stableFacilityId: firstId, officialRecordId: updatedOfficialId },
    { ...proof, action: 'add', officialRecordId: old.officialId }];
  writeFileSync(reviewPath, JSON.stringify({ indexSha256: digest(candidate + ' '), decisions }));
  rejects(candidate, /different candidate index/, '--review', reviewPath);
  const claimConflict = [...decisions, { ...proof, action: 'add', officialRecordId: updatedOfficialId }];
  writeFileSync(reviewPath, JSON.stringify({ indexSha256: digest(candidate), decisions: claimConflict }));
  rejects(candidate, /duplicateClaims/, '--review', reviewPath);
  writeFileSync(reviewPath, JSON.stringify({ indexSha256: digest(candidate), decisions }));
  const accepted = cli('--review', reviewPath);
  assert.equal(accepted.status, 0, accepted.stderr);
  const registry = json(registryPath);
  const continued = registry.records.find((r) => r.stableFacilityId === firstId);
  assert.equal(continued.officialRecordId, updatedOfficialId);
  assert.equal(continued.upstreamRecords[0].officialRecordId, old.officialId);
  assert.notEqual(registry.records.find((r) => r.officialRecordId === old.officialId).stableFacilityId, firstId);
  return { old, reused, renamed, registry };
}

async function test() {
  const { old, reused, renamed, registry } = toiletRegistryTests();
  for (const source of ['fehd', 'afcd']) execFileSync('python3', [join(root, 'scripts/check-toilet-identities.py'), source]);

  const fresh = join(scratch, 'fresh.db');
  const freshApp = loadApp(fresh);
  const freshDb = await freshApp.load('database').getDatabase();
  assert.equal((await freshDb.getFirstAsync('PRAGMA user_version')).user_version, 19);
  assert.equal(await freshApp.load('database').readLanguage(), 'system');
  freshApp.close();

  const file = join(scratch, 'upgrade.db');
  seedV7(file);
  const seedDb = new DatabaseSync(file);
  const busStopId = (number) => String(number).padStart(6, '0');
  const visit = (number) => ({
    station: { zh: '測試站', en: 'Test stop' }, destination: { zh: '總站', en: 'Terminus' },
    target: { source: 'citybus', number: String(number), direction: 'outbound', stopId: busStopId(number), stopSeq: 1 },
  });
  for (const number of [1, 2, 3]) {
    const id = JSON.stringify([JSON.stringify(['citybus', String(number), 'outbound', null]), 1, busStopId(number)]);
    seedDb.prepare(`INSERT INTO bus_favorites (id, source, route_number, direction, stop_id, stop_seq, repeated_stop,
      station_zh, station_en, destination_zh, destination_en, created_at, updated_at, pin_order)
      VALUES (?, 'citybus', ?, 'outbound', ?, 1, 0, '測試站', 'Test stop', '總站', 'Terminus', ?, ?, ?)`)
      .run(id, String(number), busStopId(number), number, number, number);
  }
  seedDb.close();
  const before = inspectV7Data(file);

  const app = loadApp(file, { failAfterV8: true });
  const db = app.load('database');
  await assert.rejects(db.getDatabase(), /Injected failure/);
  const rolledBack = new DatabaseSync(file);
  assert.equal(version(rolledBack), 7);
  assert.equal(rolledBack.prepare("SELECT 1 FROM sqlite_schema WHERE name='facility_favorites'").get(), undefined);
  rolledBack.close();
  assert.deepEqual(inspectV7Data(file), before);
  assert.equal((await (await db.getDatabase()).getFirstAsync('PRAGMA user_version')).user_version, 19);
  assert.equal(await db.readLanguage(), 'en');
  assertV7DataPreserved(file, before);

  const { nearbyFacilities, facilityId } = app.load('facilities');
  const identities = app.load('facility-identity');
  const favorites = app.load('facility-favorites');
  const counts = new Map();
  const stableKeys = new Set();
  for (const facility of nearbyFacilities) {
    const resolved = identities.resolveFacilityIdentity(facility);
    assert.equal(resolved.status, 'available', facilityId(facility));
    assert.equal(resolved.facility, facility);
    assert.equal(identities.resolveStableFacilityIdentity(resolved.identity).facility, facility);
    const { source, stableFacilityId } = resolved.identity;
    assert.equal(stableKeys.has(JSON.stringify([source, stableFacilityId])), false);
    stableKeys.add(JSON.stringify([source, stableFacilityId]));
    counts.set(source, (counts.get(source) ?? 0) + 1);
    if (source.startsWith('lcsd-')) assert.equal(stableFacilityId, facility.officialId);
  }
  assert.equal(stableKeys.size, 1256 + 417);
  assert.deepEqual(Object.fromEntries(counts), {
    'osm-supermarkets': 417, fehd: 960, afcd: 167, 'lcsd-parks': 48, 'lcsd-pet-gardens': 36, 'lcsd-inclusive-pet-parks': 45,
  });

  const catalogEntry = nearbyFacilities.find((f) => f.source === 'fehd' && f.officialId === old.officialId);
  const { identity } = await favorites.addFacilityFavorite(catalogEntry);
  const [first] = await favorites.listFacilityFavorites();
  const calls = Array.from({ length: 8 }, () => favorites.addFacilityFavorite(catalogEntry));
  await Promise.all(calls);
  assert.deepEqual(await favorites.listFacilityFavorites(), [first]);
  assert.deepEqual(first.nameSnapshot, catalogEntry.name);
  assert.equal(await favorites.isFacilityFavorite(identity), true);
  const englishOnly = nearbyFacilities.find((f) => f.source === 'fehd' && !f.name['zh-HK']);
  const { identity: englishOnlyIdentity } = await favorites.addFacilityFavorite(englishOnly);
  assert.deepEqual((await favorites.listFacilityFavorites()).find((f) => f.stableFacilityId === englishOnlyIdentity.stableFacilityId).nameSnapshot,
    { en: englishOnly.name.en });

  const park = { source: 'lcsd-parks', officialId: 'park-035' };
  const garden = { source: 'lcsd-pet-gardens', officialId: 'pet-garden-028' };
  const afcd = { source: 'afcd', officialId: 'ABD/TF/001' };
  const [{ identity: parkIdentity, facility: parkFacility }, { identity: gardenIdentity, facility: gardenFacility }] =
    await Promise.all([favorites.addFacilityFavorite(park), favorites.addFacilityFavorite(garden), favorites.addFacilityFavorite(afcd)]);
  assert.equal(parkFacility.name['zh-HK'], gardenFacility.name['zh-HK']);
  await favorites.removeFacilityFavorite(parkIdentity);
  assert.equal(await favorites.isFacilityFavorite(parkIdentity), false);
  assert.equal(await favorites.isFacilityFavorite(gardenIdentity), true);

  const afcdIdentity = identities.resolveFacilityIdentity(afcd).identity;
  await Promise.all([favorites.addFacilityFavorite(afcd), favorites.removeFacilityFavorite(afcdIdentity),
    favorites.addFacilityFavorite(afcd), favorites.removeFacilityFavorite(afcdIdentity)]);
  assert.equal(await favorites.isFacilityFavorite(afcdIdentity), false);
  const sql = new DatabaseSync(file);
  sql.exec(`CREATE TRIGGER test_reject_favorite BEFORE INSERT ON facility_favorites BEGIN SELECT RAISE(ABORT,'simulated write failure'); END;`);
  await assert.rejects(favorites.addFacilityFavorite(afcd), /simulated write failure/);
  assert.equal(await favorites.isFacilityFavorite(afcdIdentity), false);
  sql.exec('DROP TRIGGER test_reject_favorite');
  const afcdSaved = await favorites.addFacilityFavorite(afcd);
  assert.equal(afcdSaved.status, 'available');
  sql.close();
  assertV7DataPreserved(file, before);

  const buses = app.load('bus-favorites');
  const homePins = app.load('home-transport-pins');
  const pinFor = (number) => ({ mode: 'bus', id: buses.busFavoriteId(visit(number).target) });
  assert.deepEqual(await homePins.readHomePins(), [1, 2, 3].map(pinFor));
  await buses.writeBusFavorites({ type: 'save', visit: visit(4) });
  await buses.writeBusFavorites({ type: 'remove', id: buses.busFavoriteId(visit(2).target) });
  await homePins.changeHomePin({ type: 'pin', pin: pinFor(4) });
  assert.deepEqual(await homePins.readHomePins(), [1, 3, 4].map(pinFor));
  const savedBeforeClose = await favorites.listFacilityFavorites();
  app.close();

  const removeOld = (f) => f.source !== 'fehd' || f.officialId !== old.officialId;
  const variants = [
    ['unavailable', (items) => items.filter(removeOld)],
    ['needs_review', (items) => items.map((f) => removeOld(f) ? f : { ...f, ...reused })],
    ['needs_review', (items) => items.map((f) => removeOld(f) ? f : { ...f, coordinate: { latitude: 0, longitude: 0 } })],
    ['needs_review', (items) => [...items, items.find((f) => !removeOld(f))]],
    ['available', (items) => items],
    ['available', (items) => items.flatMap((f) => removeOld(f) ? [f] : [
      { ...f, ...reused }, { ...f, ...renamed },
    ]), registry],
  ];
  for (const [status, changeCatalog, updateRegistry] of variants) {
    const reopened = loadApp(file, { changeCatalog, registry: updateRegistry });
    const repo = reopened.load('facility-favorites');
    assert.deepEqual(await repo.listFacilityFavorites(), savedBeforeClose);
    const resolved = repo.resolveFacilityFavorite(first);
    assert.equal(resolved.status, status);
    assert.deepEqual(resolved.favorite.nameSnapshot, first.nameSnapshot);
    if (status !== 'available') {
      assert.equal('facility' in resolved, false);
      assert.equal((await repo.addFacilityFavorite(catalogEntry)).status, status);
    } else {
      assert.equal(resolved.facility.officialId, updateRegistry ? renamed.officialId : old.officialId);
      assert.deepEqual(resolved.facility.name, updateRegistry ? renamed.name : first.nameSnapshot);
    }
    reopened.close();
  }
  const sample = { ...catalogEntry, source: 'test' };
  const entry = { source: 'test', stableFacilityId: 'fixed', displayId: sample.officialId, category: sample.category, anchor: sample };
  const duplicateClaim = identities.createFacilityIdentityResolver([sample], [entry, { ...entry, stableFacilityId: 'different' }]);
  assert.equal(duplicateClaim.resolveCurrent(sample).status, 'needs_review');
  assert.equal(duplicateClaim.resolveStable(entry).status, 'needs_review');
  const conflictingStable = identities.createFacilityIdentityResolver([sample], [entry, { ...entry, displayId: 'other' }]);
  assert.equal(conflictingStable.resolveStable(entry).status, 'needs_review');
  const retired = identities.createFacilityIdentityResolver([sample], [{ ...entry, retired: true }]);
  assert.equal(retired.resolveStable(entry).status, 'unavailable');
}

// Render the affected card components as element trees while exercising the real Repository.
async function testNearbyFavoriteButtons() {
  const file = join(scratch, 'nearby-controls.db');
  let locale = 'zh-HK';
  let fontScale = 1;
  let notifications = 0;
  let unsubscribe;
  let listReads = 0;
  let failReadback = false;
  let releaseInitialRead;
  let releaseFirstWrite;
  let insertAttempts = 0;
  let chooseDirection;
  const openedUrls = [];
  const initialRead = new Promise((resolve) => { releaseInitialRead = resolve; });
  const firstWrite = new Promise((resolve) => { releaseFirstWrite = resolve; });
  const react = require('react');
  const stubs = {
    react: {
      ...react,
      useSyncExternalStore(subscribe, getSnapshot) {
        unsubscribe ??= subscribe(() => { notifications += 1; });
        return getSnapshot();
      },
    },
    'react-native': {
      View: 'View', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
      StyleSheet: { create: (styles) => styles, hairlineWidth: 1 },
      useWindowDimensions: () => ({ width: 320, height: 710, fontScale }),
      ActionSheetIOS: { showActionSheetWithOptions: (options, choose) => { chooseDirection = { options, choose }; } },
      Alert: { alert: () => { assert.fail('Unexpected alert'); } },
      Linking: { openURL: async (url) => { openedUrls.push(url); } },
    },
    'expo-router': {},
    'react-native-safe-area-context': {},
    '@/components/ui': { AppText: 'AppText', Icon: 'Icon' },
    '@/components/nearby-facilities-map': { facilityVisuals: {
      toilets: { icon: 'figure', color: '#246F69', surface: '#E6F3F1' },
      parks: { icon: 'tree', color: '#246F69', surface: '#E6F3F1' },
      pets: { icon: 'pawprint', color: '#246F69', surface: '#E6F3F1' },
      restaurants: { icon: 'fork.knife', color: '#246F69', surface: '#E6F3F1' },
    } },
    '@/components/nearby-search-sheet': {},
    '@/nearby-bus-location': {},
    '@/language': { useLanguage: () => ({ locale, copy: app.load('i18n').messages[locale] }) },
  };
  const app = loadApp(file, { stubs, beforeQuery: async (sql) => {
    if (sql.includes('FROM facility_favorites ORDER BY') && ++listReads === 1) {
      await initialRead;
      throw new Error('Initial read interrupted');
    }
    if (sql.includes('INSERT INTO facility_favorites') && ++insertAttempts === 1) await firstWrite;
    if (failReadback && /FROM facility_favorites WHERE source =/.test(sql) && !sql.startsWith('SELECT 1')) {
      throw new Error('Readback unavailable');
    }
  } });

  const sources = ['fehd', 'afcd', 'lcsd-parks', 'lcsd-pet-gardens', 'lcsd-inclusive-pet-parks'];
  const sampleFacilities = sources.map((source) => app.load('facilities').nearbyFacilities.find((f) => f.source === source));
  const [fehd, afcd] = sampleFacilities;
  const { FacilitySummary } = app.load('components/facility-selection-card');
  const { FacilityListRow } = app.load('app/(tabs)/nearby');
  const { loadFacilityFavorites } = app.load('facility-favorite-hooks');
  const { isFacilityFavorite } = app.load('facility-favorites');
  const { resolveFacilityIdentity } = app.load('facility-identity');
  const messages = () => app.load('i18n').messages[locale].nearby;
  let cardChanges = 0;
  const closeOrExpand = () => { cardChanges += 1; };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('Network disabled during favorite tests'); };

  function row(facility, expanded) {
    return FacilityListRow({ item: { facility, distance: 10 }, expanded, onPress: closeOrExpand });
  }
  function details(facility, mode = 'map') {
    const card = mode === 'map' ? FacilitySummary({ facility, distance: 10, onClose: closeOrExpand }) : row(facility, true);
    const component = elements(card).find((node) => node.type.name === 'FacilityDetails');
    return component.type(component.props);
  }
  function bookmark(tree) {
    return elements(tree).find((node) => node.type === 'Pressable' && node.props.accessibilityLabel);
  }
  function hasNotice(tree, text) {
    return elements(tree).some((node) => node.type === 'AppText' && node.props.children === text);
  }
  function direction(tree) {
    const component = elements(tree).find((node) => node.type.name === 'FacilityDirections');
    return component?.type(component.props);
  }

  try {
    assert.equal(elements(row(fehd, false)).some((node) => node.type.name === 'FacilityDetails'), false);
    const initial = loadFacilityFavorites();
    assert.equal(loadFacilityFavorites(), initial);
    assert.equal(bookmark(details(fehd)).props.accessibilityLabel, messages().facilityFavorites.loading);
    assert.equal(bookmark(details(fehd)).props.accessibilityState.selected, undefined);
    assert.equal(bookmark(details(fehd)).props.disabled, true);
    releaseInitialRead();
    await initial;
    const failedLoad = details(fehd);
    assert.equal(bookmark(failedLoad).props.accessibilityLabel, messages().facilityFavorites.retry);
    assert.ok(hasNotice(failedLoad, messages().facilityFavorites.read));
    await bookmark(failedLoad).props.onPress();
    assert.equal(listReads, 2);

    const unselected = bookmark(details(fehd));
    assert.equal(unselected.props.children.props.name, 'bookmark');
    assert.equal(unselected.props.accessibilityLabel, '收藏設施');
    assert.equal(unselected.props.style({ pressed: false })[0].width, 44);
    assert.equal(unselected.props.style({ pressed: false })[0].height, 44);
    const changesBeforeWrite = notifications;
    const pending = unselected.props.onPress();
    await unselected.props.onPress();
    assert.equal(bookmark(details(fehd, 'list')).props.accessibilityState.busy, true);
    assert.equal(bookmark(details(afcd)).props.accessibilityState.selected, false);
    const second = bookmark(details(afcd)).props.onPress();
    await loadFacilityFavorites(); // Same load function is reused when the App becomes active.
    releaseFirstWrite();
    await Promise.all([pending, second]);
    assert.equal(insertAttempts, 2);
    assert.equal(listReads, 2);
    assert.ok(notifications > changesBeforeWrite);
    assert.equal(bookmark(details(fehd, 'list')).props.children.props.name, 'bookmark.fill');
    assert.equal(bookmark(details(fehd, 'list')).props.accessibilityLabel, '取消收藏');
    await bookmark(details(fehd, 'list')).props.onPress();
    assert.equal(bookmark(details(fehd)).props.accessibilityState.selected, false);
    assert.equal(await isFacilityFavorite(resolveFacilityIdentity(fehd).identity), false);

    for (const facility of sampleFacilities) {
      const button = bookmark(details(facility));
      if (!button.props.accessibilityState.selected) await button.props.onPress();
      const { identity } = resolveFacilityIdentity(facility);
      assert.equal(await isFacilityFavorite(identity), true);
      assert.equal(bookmark(details(facility, 'list')).props.accessibilityState.selected, true);
      if (['fehd', 'afcd'].includes(facility.source)) assert.notEqual(identity.stableFacilityId, facility.officialId);
    }

    const db = new DatabaseSync(file);
    db.exec(`CREATE TRIGGER reject_nearby_remove BEFORE DELETE ON facility_favorites
      BEGIN SELECT RAISE(ABORT,'simulated write failure'); END;`);
    await bookmark(details(fehd)).props.onPress();
    const failedWrite = details(fehd);
    assert.equal(bookmark(failedWrite).props.accessibilityState.selected, true);
    assert.ok(hasNotice(failedWrite, messages().facilityFavorites.write));
    assert.equal(await isFacilityFavorite(resolveFacilityIdentity(fehd).identity), true);
    failReadback = true;
    await bookmark(failedWrite).props.onPress();
    const failedReadback = details(fehd);
    assert.equal(bookmark(failedReadback).props.accessibilityState.selected, undefined);
    assert.equal(bookmark(failedReadback).props.children.props.name, 'arrow.clockwise');
    failReadback = false;
    db.exec('DROP TRIGGER reject_nearby_remove');
    db.close();
    await bookmark(failedReadback).props.onPress();
    assert.equal(bookmark(details(fehd)).props.accessibilityState.selected, true);

    locale = 'en';
    fontScale = 2;
    const largeText = details(fehd, 'list');
    assert.equal(bookmark(largeText).props.accessibilityLabel, 'Remove from favorites');
    assert.ok(elements(largeText).some((node) => node.props?.style?.flexWrap === 'wrap'));
    assert.equal(cardChanges, 0);
    assert.equal(chooseDirection, undefined);
    const close = elements(FacilitySummary({ facility: fehd, distance: 10, onClose: closeOrExpand }))
      .find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === messages().closeFacility);
    assert.equal(close.props.onPress, closeOrExpand);
    for (const [i, host] of ['maps.apple.com', 'www.google.com'].entries()) {
      direction(largeText).props.onPress();
      assert.deepEqual(chooseDirection.options.options, ['Apple Maps', 'Google Maps', 'Cancel']);
      chooseDirection.choose(i);
      await new Promise(setImmediate);
      const url = new URL(openedUrls.at(-1));
      assert.equal(url.host, host);
      assert.equal(url.searchParams.get(i === 0 ? 'daddr' : 'destination'),
        `${fehd.coordinate.latitude},${fehd.coordinate.longitude}`);
    }
    await bookmark(details(fehd, 'list')).props.onPress();
    assert.equal(bookmark(details(fehd)).props.accessibilityLabel, 'Add to favorites');
    assert.equal(cardChanges, 0);
    app.close();
    unsubscribe?.();
    unsubscribe = undefined;

    const reopened = loadApp(file, { stubs });
    await reopened.load('facility-favorite-hooks').loadFacilityFavorites();
    const readBookmark = reopened.load('facility-favorite-hooks').useFacilityFavorite;
    assert.equal(readBookmark(fehd).saved, false);
    assert.ok(sampleFacilities.slice(1).every((facility) => readBookmark(facility).saved));
    reopened.close();
    unsubscribe?.();
    unsubscribe = undefined;

    const conflict = loadApp(file, { stubs, changeCatalog: (facilities) => facilities.map((facility) =>
      facility.source === afcd.source && facility.officialId === afcd.officialId
        ? { ...facility, coordinate: { latitude: 0, longitude: 0 } } : facility) });
    await conflict.load('facility-favorite-hooks').loadFacilityFavorites();
    const summary = conflict.load('components/facility-selection-card').FacilitySummary({ facility: afcd, distance: 0, onClose: closeOrExpand });
    const component = elements(summary).find((node) => node.type.name === 'FacilityDetails');
    const invalid = component.type(component.props);
    assert.equal(bookmark(invalid).props.disabled, true);
    assert.equal(bookmark(invalid).props.onPress, undefined);
    assert.equal(direction(invalid), undefined);
    assert.ok(hasNotice(invalid, messages().facilityFavorites.unavailable));
    assert.equal(await conflict.load('facility-favorites').isFacilityFavorite(resolveFacilityIdentity(afcd).identity), true);
    conflict.close();
  } finally {
    globalThis.fetch = originalFetch;
    unsubscribe?.();
    app.close();
  }
}

async function testSavedFacilityIntegration() {
  const { TabRouter } = require('expo-router/build/react-navigation/routers/TabRouter');
  const { createInitialState } = require('expo-router/build/react-navigation/core/createInitialState');
  const parsePathFile = require.resolve('expo-router/build/fork/getStateFromPath');
  const requireFromRouter = createRequire(parsePathFile);
  const pathParser = {};
  // Load Expo Router's actual parser without importing the native rendering entry point in Node.
  new Function('exports', 'require', readFileSync(parsePathFile, 'utf8'))(pathParser, (id) =>
    id === '../react-navigation/native' ? { validatePathConfig: requireFromRouter('./validatePathConfig').default } : requireFromRouter(id));
  const { resolveHref } = require('expo-router/build/link/href');
  const file = join(scratch, 'saved-facilities.db');
  const router = TabRouter({});
  const routeConfig = { routeNames: ['index', 'nearby', 'explore', 'saved'], routeParamList: {}, routeGetIdList: {} };
  let navigationState = createInitialState({ ...routeConfig, initialRouteName: 'nearby', parentChain: 'saved-test' });
  const nearbyKey = navigationState.routes.find(({ name }) => name === 'nearby').key;
  const nearbyRoute = () => navigationState.routes.find(({ key }) => key === nearbyKey);
  const actions = [];
  let focusEffect;
  let effects;
  let hookSlots;
  let cursor;
  let locale = 'zh-HK';
  let completeLocation;
  let locationSignal;
  let locationCalls = 0;
  const slots = { nearby: [], saved: [] };
  const navigation = {
    isFocused: () => navigationState.routes[navigationState.index].key === nearbyKey,
    getState: () => navigationState,
    dispatch(action) {
      const result = router.getStateForAction(navigationState, action, routeConfig);
      assert.ok(result.state, 'Expected handled navigation action');
      navigationState = result.state;
    },
  };
  const navigate = (href) => {
    const parsed = pathParser.getStateFromPath(resolveHref(href), {
      screens: { '(tabs)': { path: '(tabs)', screens: { nearby: 'nearby' } } },
    });
    const { name, params } = parsed.routes[0].state.routes[0];
    actions.push({ name, params });
    navigation.dispatch({ type: 'NAVIGATE', payload: { name, params } });
  };
  const stubs = {
    react: {
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      useEffect: (fn) => effects.push(fn),
      useRef(initial) { const index = cursor++; return hookSlots[index] ??= { current: initial }; },
      useState(initial) {
        const index = cursor++;
        if (!(index in hookSlots)) hookSlots[index] = typeof initial === 'function' ? initial() : initial;
        const state = hookSlots;
        return [state[index], (next) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
      },
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    },
    'expo-router': {
      Link: 'Link',
      useRouter: () => ({
        navigate,
        setParams(params) { navigation.dispatch({ type: 'SET_PARAMS', source: nearbyKey, payload: { params } }); },
      }),
      useLocalSearchParams: () => navigationState.routes[navigationState.index].params ?? {},
      useRoute: nearbyRoute,
      useNavigation: () => navigation,
      useFocusEffect: (fn) => { focusEffect = fn; },
    },
    'react-native': {
      View: 'View', ScrollView: 'ScrollView', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
      StyleSheet: { create: (styles) => styles, hairlineWidth: 1 },
      AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
      useWindowDimensions: () => ({ width: 320, height: 710, fontScale: 2 }),
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ bottom: 34 }) },
    '@/components/ui': {
      AppText: 'AppText', Icon: 'Icon', EmptyState: 'EmptyState', Filters: 'Filters', PageHeading: 'PageHeading', Screen: 'Screen',
    },
    '@/components/bus-ui': { BusAction: 'BusAction' },
    '@/components/saved-bus-ui': { FavoriteAction: 'FavoriteAction', FavoriteBusRow: 'FavoriteBusRow', savedBusStyles: { card: {} } },
    '@/components/nearby-facilities-map': {
      NearbyFacilitiesMap: 'NearbyFacilitiesMap',
      facilityVisuals: { toilets: { icon: 'toilet' }, pets: { icon: 'pawprint' }, parks: { icon: 'tree' }, restaurants: { icon: 'fork.knife' }, supermarkets: { icon: 'cart' } },
    },
    '@/components/nearby-search-sheet': { NearbySearchSheet: 'NearbySearchSheet' },
    '@/nearby-bus-location': {
      locateNearbyBusStops(signal, promptMode) {
        assert.equal(promptMode, locationCalls ? true : 'undetermined');
        locationCalls += 1;
        locationSignal = signal;
        return new Promise((resolve) => { completeLocation = resolve; });
      },
    },
    '@/facility-navigation': {},
    '@/bus-favorite-hooks': {
      useBusFavorites: () => ({ status: 'ready', items: [{
        id: 'bus', target: { source: 'nlb', number: 'B2' },
      }] }),
      useUnavailableFavorites: () => new Set(),
    },
    '@/language': { useLanguage: () => ({ locale, copy: app.load('i18n').messages[locale] }) },
  };
  const app = loadApp(file, { stubs });
  const { nearbyFacilities, facilityId, facilityText, visibleFacilityMarkers } = app.load('facilities');
  const { resolveFacilityIdentity } = app.load('facility-identity');
  const { loadFacilityFavorites, useFacilityFavorite } = app.load('facility-favorite-hooks');
  const { SavedBuses, SavedFacilities, default: SavedScreen } = app.load('app/(tabs)/saved');
  const NearbyScreen = app.load('app/(tabs)/nearby').default;
  const facilities = [
    nearbyFacilities.find((facility) => facility.source === 'fehd' && facility.name['zh-HK'] && facility.name.en),
    ...[['afcd', 'ABD/TF/001'], ['lcsd-parks', 'park-035'], ['lcsd-pet-gardens', 'pet-garden-028'],
      ['lcsd-inclusive-pet-parks', 'inclusive-pet-001']].map(([source, id]) =>
      nearbyFacilities.find((facility) => facility.source === source && facility.officialId === id)),
  ];
  const [toilet, afcd, park, garden, shared] = facilities;
  const copy = () => app.load('i18n').messages[locale];
  const effectsOf = (screen, component, runEffects = false) => {
    hookSlots = slots[screen];
    cursor = 0;
    effects = [];
    const tree = elements(component());
    if (runEffects) for (const effect of effects) effect();
    return tree;
  };
  const saved = (screen = SavedFacilities) => effectsOf('saved', screen);
  const nearby = () => effectsOf('nearby', NearbyScreen, true);
  const map = (tree) => tree.find(({ type }) => type === 'NearbyFacilitiesMap')?.props;
  const list = (tree) => tree.find(({ type }) => typeof type === 'function' && type.name === 'NearbyFacilitiesList')?.props;
  const filters = (tree) => tree.filter(({ type, props }) => type === 'Pressable'
    && props.accessibilityRole === 'tab' && typeof props.accessibilityState?.selected === 'boolean'
    && elements(props.children).some(n => n.type === 'AppText' && Object.values(copy().nearby.categories).includes(n.props.children)));
  const tapLabel = (tree, label) => {
    const button = tree.find(({ type, props }) => type === 'Pressable'
      && elements(props.children).some(({ type, props }) => type === 'AppText' && props.children === label));
    assert.ok(button, `Missing Nearby action: ${label}`);
    button.props.onPress();
  };
  const entries = (tree) => tree.filter(({ props }) => props?.accessibilityHint === copy().saved.facilities.locateHint);
  const name = (facility) => facilityText(facility.name, locale);
  const entry = (facility) => entries(saved()).find((row) =>
    elements(row).some(({ type, props }) => type === 'AppText' && props.children === name(facility))
    && elements(row).some(({ type, props }) => type === 'Icon' && props.name === stubs['@/components/nearby-facilities-map'].facilityVisuals[facility.category].icon));
  const remove = (tree, displayName) => tree.find(({ props }) => props?.accessibilityLabel === copy().saved.facilities.remove(displayName));
  const selectTab = (tab, params) => navigation.dispatch({ type: 'NAVIGATE', payload: { name: tab, params } });
  const tick = () => new Promise(setImmediate);

  try {
    selectTab('saved');
    assert.ok(saved().some(({ type, props }) => type === 'EmptyState' && props.title === copy().nearby.facilityFavorites.loading));
    await loadFacilityFavorites();
    assert.ok(saved().some(({ type, props }) => type === 'EmptyState' && props.title === copy().saved.facilities.emptyTitle));
    const all = saved(SavedScreen);
    assert.ok(all.findIndex(({ type }) => type === SavedBuses) < all.findIndex(({ type }) => type === SavedFacilities));
    assert.ok(saved(() => SavedBuses({ emptyTitle: '' })).some(({ type, props }) => type === 'FavoriteBusRow' && props.favorite.id === 'bus'));
    selectTab('saved', { category: 'buses' });
    assert.equal(saved(SavedScreen).some(({ type }) => type === SavedFacilities), false);
    selectTab('saved', { category: 'places' });
    assert.equal(saved(SavedScreen).some(({ type }) => type === SavedBuses), false);

    const clock = Date.now;
    let time = clock();
    try {
      Date.now = () => ++time;
      for (const facility of facilities) await useFacilityFavorite(facility).onPress();
    } finally { Date.now = clock; }
    assert.equal(entries(saved()).length, 5);
    assert.deepEqual(saved().filter(({ type, props }) => type === 'AppText' && props.variant === 'homeCardTitle')
      .map(({ props }) => props.children), [...facilities].reverse().map(name));
    locale = 'en';
    assert.ok(entry(park) && entry(garden) && entry(shared));
    assert.equal(entry(afcd).props.accessibilityHint, 'Show this facility on the Nearby map');
    assert.ok(saved().some(({ type, props }) => type === 'AppText' && props.children === name(toilet)));

    selectTab('nearby', { category: 'all', view: 'map' });
    nearby();
    const cleanup = focusEffect();
    const devicePoint = { latitude: 22.32, longitude: 114.16 };
    completeLocation({ kind: 'position', point: devicePoint });
    await tick();
    const original = map(nearby());
    assert.deepEqual(original.devicePoint, devicePoint);

    // Phase 1: exercise both languages and real filter / Map–List handlers.
    for (const language of ['zh-HK', 'en']) {
      locale = language;
      let tree = nearby();
      const heading = tree.find(({ type }) => typeof type === 'function' && type.name === 'NearbyHeading');
      const headingContent = elements(heading.type(heading.props));
      assert.deepEqual(headingContent.filter(({ type }) => type === 'AppText').map(({ props }) => props.children),
        [language === 'zh-HK' ? '附近生活設施' : 'Nearby Facilities'], 'Only the title remains in the heading');
      assert.ok(headingContent.some(({ type }) => typeof type === 'function' && type.name === 'FacilitySourceInfo'));
      assert.deepEqual(filters(tree).map(({ props }) => elements(props.children).find(({ type }) => type === 'AppText').props.children),
        language === 'zh-HK' ? ['公廁', '寵物公園', '公園', '餐廳', '超級市場'] : ['Toilets', 'Pet gardens', 'Parks', 'Restaurants', 'Supermarkets']);

      for (const category of ['toilets', 'pets', 'parks']) {
        tapLabel(tree, copy().nearby.categories[category]);
        tree = nearby();
        const filtered = map(tree).items;
        assert.ok(!tree.some(({ type }) => type === 'TabSwipeRegion'), 'Map and its controls stay outside the swipe detector');
        assert.ok(filtered.every(({ facility }) => facility.category === category));
        assert.equal(filters(tree).filter(({ props }) => props.accessibilityState.selected).length, 1);
        tapLabel(tree, copy().nearby.list);
        tree = nearby();
        assert.equal(map(tree), undefined);
        assert.equal(list(tree).category, category);
        const swipeRegion = tree.find(({ type }) => type === 'TabSwipeRegion');
        assert.equal(swipeRegion.props.children.type.name, 'NearbyFacilitiesList');
        assert.ok(!elements(swipeRegion).some(({ props }) => props.horizontal));
        assert.deepEqual(list(tree).items, filtered, 'Map and List use the same filtered facilities and distances');
        tapLabel(tree, copy().nearby.map);
        tree = nearby();
        assert.equal(list(tree), undefined);
        assert.deepEqual(map(tree).items, filtered);
        assert.deepEqual(map(tree).devicePoint, devicePoint);
      }

      for (const view of ['map', 'list']) {
        selectTab('nearby', { category: 'bus', view });
        tree = nearby();
        assert.equal(filters(tree)[0].props.accessibilityState.selected, true, 'Legacy bus/All selection falls back to Toilets');
        assert.deepEqual((map(tree) ?? list(tree)).items, original.items);
      }
      selectTab('nearby', { category: 'all', view: 'map' });
    }

    original.onAreaBrowsed();
    void original.onLocate();
    const oldSignal = locationSignal;

    // Switch from a different category and list mode before the map imperative handle exists.
    selectTab('nearby', { category: 'pets', view: 'list' });
    nearby();
    selectTab('saved');
    entry(afcd).props.onPress();
    assert.equal(actions.at(-1).params.savedFacilityId, resolveFacilityIdentity(afcd).identity.stableFacilityId);
    assert.equal(nearbyRoute().key, nearbyKey);
    nearby();
    const focused = map(nearby());
    assert.equal(focused.selectedId, facilityId(afcd));
    assert.equal(focused.initialRegion.latitude, afcd.coordinate.latitude);
    assert.equal(focused.initialRegion.longitude, afcd.coordinate.longitude);
    assert.equal(nearbyRoute().params.category, 'toilets');
    assert.equal(nearbyRoute().params.savedFacilityRequest, undefined);
    assert.equal(focused.areaPending, false);
    assert.deepEqual(focused.devicePoint, devicePoint);
    assert.equal(oldSignal.aborted, true);
    completeLocation({ kind: 'position', point: { latitude: 22.27, longitude: 114.2 } });
    await tick();
    assert.equal(map(nearby()).selectedId, facilityId(afcd));
    assert.deepEqual(map(nearby()).devicePoint, devicePoint);
    assert.equal(map(nearby()).items.find(({ id }) => id === facilityId(afcd)).distance,
      original.items.find(({ id }) => id === facilityId(afcd)).distance,
      'Viewing a saved facility keeps the existing reference distance');
    assert.equal(visibleFacilityMarkers(focused.items, focused.initialRegion, { width: 320, height: 340 }, focused.selectedId)
      .some((marker) => marker.kind === 'facility' && marker.item.id === focused.selectedId), true);
    assert.equal(useFacilityFavorite(afcd).saved, true);
    assert.equal(locationCalls, 2);

    // Manual place selection still changes the shared Map / List search center.
    nearby().find(({ type, props }) => type === 'Pressable'
      && props.accessibilityHint === copy().nearby.searchPlaces).props.onPress();
    const searchSheet = nearby().find(({ type }) => type === 'NearbySearchSheet');
    assert.ok(searchSheet);
    searchSheet.props.onChoose({ kind: 'landmark', landmark: 'central' });
    let manualTree = nearby();
    const central = app.load('nearby-bus-landmarks').nearbyBusLandmarks.central;
    assert.equal(manualTree.some(({ type }) => type === 'NearbySearchSheet'), false);
    assert.deepEqual(map(manualTree).placePin.point, central);
    assert.equal(map(manualTree).initialRegion.latitude, central.latitude);
    assert.equal(map(manualTree).initialRegion.longitude, central.longitude);
    assert.deepEqual(map(manualTree).devicePoint, devicePoint);
    const manualItems = map(manualTree).items;
    tapLabel(manualTree, copy().nearby.list);
    manualTree = nearby();
    assert.equal(list(manualTree).centerName, copy().nearbyBus.landmarks.central);
    assert.deepEqual(list(manualTree).items, manualItems);
    assert.equal(locationCalls, 2, 'Manual place selection does not start another GPS request');

    // Two official facilities share a Chinese name but remain different categories and identities.
    assert.equal(park.name['zh-HK'], garden.name['zh-HK']);
    selectTab('saved');
    const choosePark = entry(park).props.onPress;
    const chooseGarden = entry(garden).props.onPress;
    choosePark();
    chooseGarden();
    nearby();
    assert.equal(map(nearby()).selectedId, facilityId(garden));
    const token = actions.at(-1).params.savedFacilityRequest;
    map(nearby()).onDismiss();
    nearby();
    focusEffect()();
    assert.equal(map(nearby()).selectedId, undefined);
    chooseGarden();
    assert.notEqual(actions.at(-1).params.savedFacilityRequest, token);
    nearby();
    assert.equal(map(nearby()).selectedId, facilityId(garden));

    // A saved request may arrive while another tab is taking focus. Ignore it offscreen
    // and handle the newest request on return, even before local params re-render.
    choosePark();
    selectTab('explore');
    nearby();
    assert.equal(nearbyRoute().params.savedFacilityRequest, actions.at(-1).params.savedFacilityRequest);
    chooseGarden();
    focusEffect()();
    assert.equal(map(nearby()).selectedId, facilityId(garden));
    navigate({ pathname: '/(tabs)/nearby', params: {
      view: 'map', category: 'pets', savedFacilitySource: afcd.source, savedFacilityId: afcd.officialId, savedFacilityRequest: 'bad-id',
    } });
    assert.equal(actions.at(-1).params.savedFacilityId, 'ABD/TF/001');
    nearby();
    assert.equal(map(nearby()).selectedId, facilityId(garden));
    assert.equal(nearbyRoute().params.savedFacilityRequest, undefined);
    cleanup();

    selectTab('saved');
    const db = new DatabaseSync(file);
    const routeChanges = actions.length;
    const pause = db.prepare(`CREATE TRIGGER reject_saved_remove BEFORE DELETE ON facility_favorites
      BEGIN SELECT RAISE(ABORT,'simulated deletion failure'); END`);
    pause.run();
    remove(saved(), name(toilet)).props.onPress();
    await tick();
    assert.ok(saved().some(({ props }) => props?.accessibilityRole === 'alert'));
    assert.ok(entry(toilet));
    assert.equal(useFacilityFavorite(toilet).saved, true);
    db.exec('DROP TRIGGER reject_saved_remove');
    db.close();
    const removeToilet = remove(saved(), name(toilet)).props.onPress;
    removeToilet();
    removeToilet();
    await tick();
    assert.equal(entry(toilet), undefined);
    assert.equal(useFacilityFavorite(toilet).saved, false);
    assert.equal(actions.length, routeChanges);
    app.close();

    const reopenForMissing = loadApp(file, { stubs, changeCatalog: (items) => items.flatMap((facility) => {
      if (facilityId(facility) === facilityId(afcd)) return [];
      return facilityId(facility) === facilityId(garden) ? [facility, facility] : [facility];
    }) });
    const reopenedHook = reopenForMissing.load('facility-favorite-hooks');
    await reopenedHook.loadFacilityFavorites();
    const reopened = saved(reopenForMissing.load('app/(tabs)/saved').SavedFacilities);
    assert.equal(entries(reopened).length, 2);
    for (const [facility, status] of [[afcd, copy().saved.facilities.unavailable], [garden, copy().saved.facilities.needsReview]]) {
      assert.ok(reopened.some(({ type, props }) => type === 'AppText' && props.children === name(facility)));
      assert.ok(reopened.some(({ type, props }) => type === 'AppText' && props.children === status));
      assert.ok(remove(reopened, name(facility)));
    }
    remove(reopened, name(afcd)).props.onPress();
    await tick();
    assert.equal(reopenedHook.useFacilityFavorites().items.length, 3);
    reopenForMissing.close();
  } finally {
    app.close();
  }
}

async function testRouteStopQuickFavorite() {
  const file = join(scratch, 'route-stop-favorites.db');
  let locale = 'zh-HK';
  let opened;
  let holdInsert = false;
  let failReads = false;
  let inserts = 0;
  let reads = 0;
  let enterInsert;
  let releaseInsert;
  const insertStarted = new Promise((resolve) => { enterInsert = resolve; });
  const blocked = new Promise((resolve) => { releaseInsert = resolve; });
  const stubs = {
    react: {
      useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
      useRef: (initial) => ({ current: initial }),
      useEffect: () => {},
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      useSyncExternalStore: (_subscribe, read) => read(),
    },
    'expo-router': { useLocalSearchParams: () => ({}), useFocusEffect: () => {}, useRouter: () => ({ push: (href) => { opened = href; } }) },
    'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    'react-native': {
      Pressable: 'Pressable', View: 'View', ActivityIndicator: 'ActivityIndicator',
      StyleSheet: { create: (styles) => styles, hairlineWidth: 1 },
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/ui': { AppText: 'AppText', Icon: 'Icon', Screen: 'Screen' },
    '@/components/bus-ui': { BusAction: 'BusAction' },
    '@/components/nearby-facilities-map': {},
    '@/components/saved-bus-ui': { FavoriteAction: 'FavoriteAction', FavoriteBusRow: 'FavoriteBusRow', savedBusStyles: { card: {} } },
    '@/bus-stop-hooks': { useRouteStopNames: () => ({ names: {} }) },
    '@/route-stop-recommendation': {},
    '@/bus-eta-hooks': { useBusEta: () => ({ now: Date.now(), loading: false }) },
    '@/language': { useLanguage: () => ({ locale, copy: app.load('i18n').messages[locale] }) },
  };
  const app = loadApp(file, { stubs, beforeQuery: (sql) => {
    if (sql.startsWith('SELECT * FROM bus_favorites')) {
      reads += 1;
      if (failReads) throw new Error('Cannot read bus favorites');
    }
    if (sql.includes('INSERT INTO bus_favorites')) {
      inserts += 1;
      if (holdInsert) {
        enterInsert();
        return blocked;
      }
    }
  } });
  const bus = app.load('bus-favorites');
  const { readEtaTarget } = app.load('bus-eta');
  const { loadBusFavorites, useBusFavorites } = app.load('bus-favorite-hooks');
  const { SelectedStopCard } = app.load('app/bus/route');
  const { EtaDetails } = app.load('app/bus/eta');
  const { SavedBuses } = app.load('app/(tabs)/saved');
  const labels = () => app.load('i18n').messages[locale];
  const visit = (target) => ({
    target, station: { zh: '測試站', en: 'A long station name for Dynamic Type' }, destination: { zh: '總站', en: 'Terminus' },
    destinationStopId: target.source === 'citybus' ? '000999' : undefined,
  });
  const a = visit({ source: 'citybus', number: '1', direction: 'outbound', stopId: '000123', stopSeq: 2 });
  const b = visit({ ...a.target, direction: 'inbound' });
  const legacy = visit({ ...a.target, stopId: '000456' });
  const kmb = visit({ source: 'kmbLwb', number: '5', direction: 'inbound', serviceType: '2', stopId: '0123456789ABCDEF', stopSeq: 3 });
  const nlb = visit({ source: 'nlb', number: 'B2', routeId: '413', stopId: '214', stopSeq: 4, repeatedStop: true });
  const tree = (v) => elements(SelectedStopCard({ visit: v, name: v.station[locale === 'en' ? 'en' : 'zh'],
    direction: 'Terminus', cooldowns: new Map() }));
  const button = (v) => tree(v).find(({ type, props }) => type === 'Pressable' && props.accessibilityLabel);
  const icon = (v) => elements(button(v)).find(({ type }) => type === 'Icon')?.props.name;
  const etaButton = (v) => elements(EtaDetails({ initialTarget: v.target, station: v.station, destination: v.destination,
    destinationStopId: v.destinationStopId })).find(({ type, props }) => type === 'Pressable'
    && [labels().busFavorites.save, labels().busFavorites.remove].includes(props.accessibilityLabel));
  const rows = () => elements(SavedBuses({ emptyTitle: '' })).filter(({ type }) => type === 'FavoriteBusRow')
    .map(({ props }) => props.favorite);
  const tick = () => new Promise(setImmediate);

  try {
    assert.equal(button(a).props.accessibilityState.selected, undefined);
    assert.equal(button(a).props.disabled, true);
    assert.ok(elements(button(a)).some(({ type }) => type === 'ActivityIndicator'));
    await loadBusFavorites();
    assert.equal(icon(a), 'bookmark');
    assert.equal(button(a).props.accessibilityLabel, '測試站 · 未收藏 · 收藏此站');
    assert.equal(button(a).props.accessibilityState.selected, false);
    const buttonStyle = button(a).props.style({ pressed: false })[0];
    assert.equal(buttonStyle.width, 44);
    assert.equal(buttonStyle.height, 44);
    assert.ok(elements(button(a)).every(({ type }) => type !== 'AppText'));
    assert.ok(tree(a).some(({ type, props }) => type === 'AppText' && props.children === labels().busEta.nextArrival));
    etaButton(legacy).props.onPress();
    await tick();
    const homePins = app.load('home-transport-pins');
    const legacyPin = { mode: 'bus', id: bus.busFavoriteId(legacy.target) };
    assert.deepEqual(await homePins.readHomePins(), [], 'Saving the B2/stop does not pin it');
    await homePins.changeHomePin({ type: 'pin', pin: legacyPin });

    holdInsert = true;
    const firstPress = button(a).props.onPress;
    const savingA = firstPress();
    await insertStarted;
    await firstPress();
    assert.equal(button(b).props.accessibilityState.selected, false);
    assert.equal(button(a).props.accessibilityState.busy, true);
    assert.equal(button(a).props.onPress, undefined);
    const savingB = button(b).props.onPress();
    holdInsert = false;
    releaseInsert();
    await Promise.all([savingA, savingB]);
    assert.equal(inserts, 3);
    assert.equal(opened, undefined);
    assert.equal(icon(a), 'bookmark.fill');
    assert.equal(icon(b), 'bookmark.fill');
    assert.equal(button(a).props.accessibilityLabel, '測試站 · 已收藏 · 取消收藏');
    assert.equal(etaButton(a).props.accessibilityState.selected, true);
    assert.deepEqual(await homePins.readHomePins(), [legacyPin]);

    etaButton(a).props.onPress();
    await tick();
    assert.equal(button(a).props.accessibilityState.selected, false);
    assert.equal(button(b).props.accessibilityState.selected, true);
    assert.equal(rows().length, 2);
    for (const v of [kmb, nlb]) {
      await button(v).props.onPress();
      const link = tree(v).find(({ type, props }) => type === 'Pressable' && !props.accessibilityLabel);
      link.props.onPress();
      assert.equal(opened.pathname, '/bus/eta');
      assert.deepEqual(readEtaTarget(opened.params), v.target);
      assert.equal(etaButton(v).props.accessibilityState.selected, true);
    }

    const sql = new DatabaseSync(file);
    sql.exec(`CREATE TRIGGER reject_bus_delete BEFORE DELETE ON bus_favorites
      BEGIN SELECT RAISE(ABORT, 'test rejected deletion'); END;`);
    const readsBeforeFailure = reads;
    await button(b).props.onPress();
    assert.equal(reads - readsBeforeFailure, 1);
    assert.equal(button(b).props.accessibilityState.selected, true);
    assert.ok(tree(b).some(({ props }) => props?.children === labels().busFavorites.saveError));
    assert.equal(tree(kmb).some(({ props }) => props?.accessibilityRole === 'alert'), false);
    sql.exec('DROP TRIGGER reject_bus_delete');
    sql.close();

    failReads = true;
    await button(b).props.onPress();
    assert.equal(button(b).props.accessibilityState.selected, undefined);
    assert.equal(icon(b), 'arrow.clockwise');
    assert.match(button(b).props.accessibilityLabel, new RegExp(labels().bus.retry));
    assert.equal(useBusFavorites().status, 'error');
    failReads = false;
    await button(b).props.onPress();
    assert.equal(button(b).props.accessibilityState.selected, true);

    locale = 'en';
    assert.match(button(a).props.accessibilityLabel, /long station name.*Not saved.*Save stop/);
    assert.match(button(b).props.accessibilityLabel, /long station name.*Saved.*Remove from saved/);
    assert.ok(elements(button(b)).every(({ type }) => type !== 'AppText'));
    await button(b).props.onPress();
    assert.equal(etaButton(b).props.accessibilityState.selected, false);
    app.close();

    const reopened = loadApp(file, { stubs });
    const current = await reopened.load('bus-favorites').readBusFavorites();
    assert.deepEqual(new Set(current.map(({ id }) => id)), new Set([legacy, kmb, nlb].map(({ target }) => bus.busFavoriteId(target))));
    assert.deepEqual(await reopened.load('home-transport-pins').readHomePins(), [legacyPin]);
    reopened.close();
  } finally {
    app.close();
  }
}

async function testRailwayFavorites() {
  const file = join(scratch, 'railway.db');
  seedV7(file);
  const seed = new DatabaseSync(file);
  seed.exec(sqlFromSource[7]);
  seed.exec(`INSERT INTO bus_favorites (id, source, route_number, direction, stop_id, stop_seq, repeated_stop,
    station_zh, station_en, destination_zh, destination_en, created_at, updated_at, pin_order)
    VALUES ('legacy-bus', 'citybus', '1', 'outbound', '000001', 1, 0, '舊站', 'Legacy stop', '終點', 'End', 10, 10, 1);
    INSERT INTO facility_favorites VALUES ('lcsd-parks', 'park-035', '香港公園', 'Hong Kong Park', 'parks', 11, 11);`);
  const originalFacilities = seed.prepare('SELECT * FROM facility_favorites').all();
  seed.close();
  const oldData = inspectV7Data(file);
  const migration = loadApp(file, { failAfterV9: true });
  await assert.rejects(migration.load('database').getDatabase(), /after v9 DDL/);
  const rolledBack = new DatabaseSync(file);
  assert.equal(version(rolledBack), 8);
  assert.equal(rolledBack.prepare("SELECT 1 FROM sqlite_schema WHERE name='railway_favorites'").get(), undefined);
  assert.deepEqual(rolledBack.prepare('SELECT * FROM facility_favorites').all(), originalFacilities);
  rolledBack.close();
  assert.deepEqual(inspectV7Data(file), oldData);
  await migration.load('database').getDatabase();
  migration.close();
  assertV7DataPreserved(file, oldData);

  let locale = 'zh-HK';
  let params = {};
  let slots = [];
  let cursor = 0;
  let effects = [];
  let writes = 0;
  let failWrite = false;
  let failRead = false;
  let gate;
  const opened = [];
  const pinAlerts = [];
  const actionSheets = [];
  let cardWidth = 402;
  let fontScale = 1;
  const stubs = {
    react: {
      useState(initial) {
        const index = cursor++;
        const current = slots;
        if (!(index in current)) current[index] = typeof initial === 'function' ? initial() : initial;
        return [current[index], (next) => { current[index] = typeof next === 'function' ? next(current[index]) : next; }];
      },
      useRef: (current) => ({ current }),
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      useEffect: (fn) => effects.push(fn),
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    },
    'react-native': { View: 'View', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
      ActionSheetIOS: { showActionSheetWithOptions: (options, choose) => actionSheets.push({ options, choose }) },
      Alert: { alert: (...args) => pinAlerts.push(args) }, useWindowDimensions: () => ({ width: cardWidth, fontScale }),
      StyleSheet: { create: (styles) => styles, hairlineWidth: 1 }, Keyboard: { dismiss() {} } },
    'expo-router': { Link: 'Link', useFocusEffect() {}, useLocalSearchParams: () => params,
      useRouter: () => ({ push: (href) => opened.push(href), setParams: (next) => { params = { ...params, ...next }; } }) },
    '@/components/ui': Object.fromEntries(['AppText', 'Icon', 'EmptyState', 'Filters', 'PageHeading', 'Screen'].map((name) => [name, name])),
    '@/components/saved-bus-ui': { FavoriteAction: 'FavoriteAction', FavoriteBusRow: 'FavoriteBusRow', savedBusStyles: { card: {} } },
    '@/components/bus-ui': { BusAction: 'BusAction' },
    '@/components/nearby-facilities-map': { facilityVisuals: {} },
    '@/mtr-next-train-hooks': { useMtrNextTrains() { throw new Error('Saved list must not request ETA'); } },
    '@/components/light-rail-next-trains': { LightRailNextTrains: 'LightRailNextTrains' },
    '@/language': { useLanguage: () => ({ locale, copy: app.load('i18n').messages[locale] }) },
  };
  const app = loadApp(file, { stubs, beforeQuery: async (sql) => {
    if (!sql.includes('railway_favorites')) return;
    if (/^(INSERT|DELETE)/.test(sql)) {
      writes++;
      if (gate) await gate;
      if (failWrite) { failWrite = false; throw new Error('Write fixture'); }
    }
    if (sql.startsWith('SELECT') && failRead) { failRead = false; throw new Error('Read fixture'); }
  } });
  const repository = app.load('railway-favorites');
  const hooks = app.load('railway-favorite-hooks');
  const pair = (mode, lineId, stationId) => ({ mode, lineId, stationId, directionId: mode === 'mtr' ? 'UP' : ['705', '706'].includes(lineId) ? 'loop' : '1' });
  const isl = pair('mtr', 'ISL', 'ADM');
  const eal = pair('mtr', 'EAL', 'ADM');
  const lr610 = pair('light_rail', '610', '380');
  const lr614 = pair('light_rail', '614', '380');
  const lr705 = pair('light_rail', '705', '430');
  const lr706 = pair('light_rail', '706', '430');
  const hoiWong = pair('light_rail', '614', '250');
  const identities = [isl, eal, lr610, lr614, lr705, lr706, hoiWong];
  const list = () => repository.listRailwayFavorites();
  const copy = () => app.load('i18n').messages[locale];
  function render(component, props = {}, state = []) {
    slots = state; cursor = 0; effects = [];
    const tree = elements(component(props));
    effects.forEach((effect) => effect());
    return tree;
  }
  const hasText = (tree, value) => tree.some(({ props }) => props?.children === value || props?.title === value);
  try {
    const db = await app.load('database').getDatabase();
    assert.equal((await db.getFirstAsync('PRAGMA user_version')).user_version, 19);
    assert.deepEqual(await db.getAllAsync('SELECT * FROM facility_favorites'), originalFacilities);
    const oldBus = await app.load('bus-favorites').readBusFavorites();
    assert.equal(oldBus[0].id, 'legacy-bus');
    assert.deepEqual(await app.load('home-transport-pins').readHomePins(), [{ mode: 'bus', id: 'legacy-bus' }]);
    let time = 100;
    const clock = Date.now;
    try {
      Date.now = () => ++time;
      for (const identity of identities) await repository.setRailwayFavorite(identity, true);
    } finally { Date.now = clock; }
    const initial = await list();
    assert.deepEqual(initial.map(({ id }) => id), [...identities].reverse().map(repository.railwayFavoriteId));
    assert.equal(new Set(initial.map(({ id }) => id)).size, 7);
    assert.equal(initial[0].stationSnapshot.zh, '海皇路');
    await Promise.all(Array.from({ length: 5 }, () => repository.setRailwayFavorite(isl, true)));
    assert.deepEqual(await list(), initial, 'Duplicate inserts preserve original timestamps and sorting');
    for (const identity of [pair('mtr', 'ISL', '金鐘'), pair('mtr', 'ISL', 'HOK'), pair('light_rail', '610', '250'),
      pair('light_rail', 'special', '380'), pair('light_rail', '610', 'YUL')]) {
      assert.equal(repository.railwayFavoriteHref(identity), undefined);
      await assert.rejects(repository.setRailwayFavorite(identity, true), /Unavailable/);
    }
    assert.deepEqual(repository.railwayFavoriteHref(eal), { pathname: '/mtr/[kind]', params: { kind: 'station', code: 'ADM', line: 'EAL', direction: 'UP' } });
    assert.deepEqual(repository.railwayFavoriteHref(lr706), { pathname: '/light-rail/[kind]', params: { kind: 'stop', id: '430', route: '706', direction: 'loop' } });
    await repository.setRailwayFavorite(isl, false);
    assert.ok((await list()).some(({ id }) => id === repository.railwayFavoriteId(eal)));
    await repository.setRailwayFavorite(isl, true);

    failRead = true;
    await hooks.loadRailwayFavorites();
    assert.equal(hooks.useRailwayFavorites().status, 'error');
    const beforeRetry = writes;
    await hooks.useRailwayFavorite(isl).onPress();
    assert.equal(writes, beforeRetry, 'Read retry must not toggle a saved item');
    assert.equal(hooks.useRailwayFavorite(isl).saved, true);

    let release;
    gate = new Promise((resolve) => { release = resolve; });
    const changing = hooks.useRailwayFavorite(isl).onPress();
    assert.equal(hooks.useRailwayFavorite(isl).busy, true);
    await hooks.useRailwayFavorite(isl).onPress(); // A stale / rapid second press is ignored.
    release(); gate = undefined;
    await changing;
    assert.equal(hooks.useRailwayFavorite(isl).saved, false);
    await hooks.useRailwayFavorite(isl).onPress();
    failWrite = true;
    await hooks.useRailwayFavorite(isl).onPress();
    assert.equal(hooks.useRailwayFavorite(isl).saved, true);
    assert.equal(hooks.useRailwayFavorite(isl).issue, 'write');
    failRead = true;
    await hooks.useRailwayFavorite(isl).onPress(); // Removal committed, read-back failed.
    assert.equal(hooks.useRailwayFavorite(isl).issue, 'read');
    const uncertainWrites = writes;
    await hooks.useRailwayFavorite(isl).onPress();
    assert.equal(writes, uncertainWrites, 'Uncertain removal retries only the read');
    assert.equal(hooks.useRailwayFavorite(isl).saved, false);
    await Promise.all([hooks.useRailwayFavorite(isl).onPress(), hooks.useRailwayFavorite(eal).onPress()]);
    assert.equal(hooks.useRailwayFavorite(isl).saved, true);
    assert.equal(hooks.useRailwayFavorite(eal).saved, false);
    await hooks.useRailwayFavorite(eal).onPress();

    // MTR detail shares the actual selected forecast line; unknown/global context requires a choice.
    const { MtrNextTrains } = app.load('components/mtr-next-trains');
    const { findMtrStation } = app.load('mtr-static');
    const { RailwayFavoriteAction: action, RailwayStationHeading: heading } = app.load('components/railway-favorite-action');
    const headingProps = (tree) => tree.find(({ type }) => type === heading).props;
    const buttonProps = (tree) => {
      const button = tree.find(({ type }) => type.name === 'FavoriteButton');
      return render(button.type, button.props).find(({ type }) => type === 'Pressable').props;
    };
    const favoriteButton = (identity) => buttonProps(render(action, { identity }));
    const titleButton = (tree) => {
      const header = render(heading, headingProps(tree));
      const savedAction = header.find(({ type }) => type === action);
      return savedAction ? favoriteButton(savedAction.props.identity) : buttonProps(header);
    };
    const directionChoice = app.load('components/railway-direction-choice').RailwayDirectionChoice;
    const chooseDirection = (tree, id) => tree.find(({ type }) => type === directionChoice).props.onSelect(id);
    const mtrState = [];
    const scrolls = [];
    const scrollRef = { current: { scrollTo: (request) => scrolls.push(request) } };
    const mtrProps = { station: findMtrStation('ADM'), scrollRef };
    let mtr = render(MtrNextTrains, mtrProps, mtrState);
    assert.equal(headingProps(mtr).identity, undefined);
    const mtrWrites = writes;
    mtr.find(({ props }) => props?.onLayout).props.onLayout({ nativeEvent: { layout: { y: 180 } } });
    titleButton(mtr).onPress();
    assert.deepEqual(scrolls.at(-1), { y: 180, animated: false });
    assert.equal(writes, mtrWrites, 'A title button with no line context only reveals the existing selector');
    assert.equal(mtr.filter(({ type }) => type === 'Filters').length, 1);
    assert.equal(mtr.some(({ type }) => type === action), false);
    mtr.find(({ type }) => type === 'Filters').props.onSelect('ISL');
    mtr = render(MtrNextTrains, mtrProps, mtrState);
    assert.equal(headingProps(mtr).identity, undefined, 'Changing route clears the selected direction');
    chooseDirection(mtr, 'UP');
    mtr = render(MtrNextTrains, mtrProps, mtrState);
    assert.deepEqual(headingProps(mtr).identity, isl);
    assert.equal(titleButton(mtr).accessibilityState.selected, true);
    assert.ok(titleButton(mtr).accessibilityLabel.includes('港島綫'));
    assert.ok(mtr.findIndex(({ type }) => type === heading) < mtr.findIndex(({ type }) => type === 'Filters'));
    assert.equal(mtr.some(({ type }) => type === action), false, 'No standalone favorite remains between filters and forecast');
    mtr.find(({ type }) => type === 'Filters').props.onSelect('EAL');
    mtr = render(MtrNextTrains, mtrProps, mtrState);
    assert.equal(headingProps(mtr).identity, undefined, 'Changing route clears the selected direction');
    chooseDirection(mtr, 'UP');
    mtr = render(MtrNextTrains, mtrProps, mtrState);
    assert.deepEqual(headingProps(mtr).identity, eal);
    for (const language of ['zh-HK', 'en']) {
      locale = language;
      assert.equal(favoriteButton(isl).accessibilityState.selected, true);
      const savedStyle = Object.assign({}, ...favoriteButton(isl).style({ pressed: false }).filter(Boolean));
      assert.ok(savedStyle.minHeight >= 44 && savedStyle.minWidth >= 44);
      assert.ok(favoriteButton(isl).accessibilityLabel.includes(language === 'en' ? 'Admiralty' : '金鐘'));
      favoriteButton(isl).onPress();
      assert.equal(favoriteButton(isl).disabled, true);
      await new Promise(setImmediate);
      assert.equal(favoriteButton(isl).accessibilityState.selected, false);
      const unsavedStyle = Object.assign({}, ...favoriteButton(isl).style({ pressed: false }).filter(Boolean));
      assert.notEqual(savedStyle.backgroundColor, unsavedStyle.backgroundColor);
      assert.ok(elements({ props: favoriteButton(isl) }).some(({ props }) => props?.children === copy().railwayFavorites.save));
      // Switching from saved East Rail to now-unsaved Island Line must update the title immediately.
      mtr.find(({ type }) => type === 'Filters').props.onSelect('ISL');
      mtr = render(MtrNextTrains, mtrProps, mtrState);
      assert.equal(headingProps(mtr).identity, undefined, 'Changing route clears the selected direction');
      chooseDirection(mtr, 'UP');
      mtr = render(MtrNextTrains, mtrProps, mtrState);
      assert.equal(titleButton(mtr).accessibilityState.selected, false);
      mtr.find(({ type }) => type === 'Filters').props.onSelect('EAL');
      mtr = render(MtrNextTrains, mtrProps, mtrState);
      assert.equal(headingProps(mtr).identity, undefined, 'Changing route clears the selected direction');
      chooseDirection(mtr, 'UP');
      mtr = render(MtrNextTrains, mtrProps, mtrState);
      assert.equal(titleButton(mtr).accessibilityState.selected, true);
      assert.equal(hooks.useRailwayFavorite(eal).saved, true, 'Toggling Island Line does not remove East Rail at Admiralty');
      favoriteButton(isl).onPress();
      await new Promise(setImmediate);
      assert.equal(favoriteButton(isl).accessibilityState.selected, true);
      const buttonTree = render(action, { identity: isl });
      assert.ok(buttonTree.some(({ props }) => props?.label === copy().railwayFavorites.saved));
    }
    // Explicit selection changes only that direction's saved state, never another direction.
    const opposite = { ...isl, directionId: 'DOWN' };
    const explicitMtrState = [];
    const explicitMtrProps = { station: findMtrStation('ADM'), initialLine: 'ISL', initialDirection: 'UP' };
    let explicitMtr = render(MtrNextTrains, explicitMtrProps, explicitMtrState);
    assert.deepEqual(headingProps(explicitMtr).identity, isl);
    explicitMtr.find(({ type }) => type.name === 'RailwayForecastHeading').props.onViewAll();
    explicitMtr = render(MtrNextTrains, explicitMtrProps, explicitMtrState);
    chooseDirection(explicitMtr, 'DOWN');
    explicitMtr = render(MtrNextTrains, explicitMtrProps, explicitMtrState);
    assert.deepEqual(headingProps(explicitMtr).identity, opposite);
    assert.equal(titleButton(explicitMtr).accessibilityState.selected, false);
    titleButton(explicitMtr).onPress();
    await new Promise(setImmediate);
    assert.equal(titleButton(explicitMtr).accessibilityState.selected, true);
    assert.equal(hooks.useRailwayFavorite(isl).saved, true);
    titleButton(explicitMtr).onPress();
    await new Promise(setImmediate);
    assert.equal(hooks.useRailwayFavorite(opposite).saved, false);
    assert.equal(hooks.useRailwayFavorite(isl).saved, true);
    const invalidMtr = render(MtrNextTrains, { station: findMtrStation('ADM'), initialLine: 'AEL' });
    assert.equal(headingProps(invalidMtr).identity, undefined);

    const { LightRailStationServices, LightRailRouteStops } = app.load('app/light-rail/[kind]');
    const { findLightRailStop, findLightRailRoute } = app.load('light-rail-static');
    const lrState = [];
    const lrProps = { station: findLightRailStop('380'), scrollRef };
    let lr = render(LightRailStationServices, lrProps, lrState);
    assert.equal(headingProps(lr).identity, undefined);
    const lrWrites = writes;
    lr.find(({ props }) => props?.onLayout).props.onLayout({ nativeEvent: { layout: { y: 195 } } });
    titleButton(lr).onPress();
    assert.deepEqual(scrolls.at(-1), { y: 195, animated: false });
    assert.equal(writes, lrWrites);
    assert.equal(lr.filter(({ type }) => type === 'Filters').length, 1);
    lr.find(({ type }) => type === 'Filters').props.onSelect('610');
    lr = render(LightRailStationServices, lrProps, lrState);
    assert.equal(headingProps(lr).identity, undefined, 'Changing route clears the selected direction');
    chooseDirection(lr, '1');
    lr = render(LightRailStationServices, lrProps, lrState);
    assert.deepEqual(headingProps(lr).identity, lr610);
    assert.equal(lr.find(({ type }) => type === 'LightRailNextTrains').props.selectedRoute, '610');
    assert.ok(lr.findIndex(({ type }) => type === heading) < lr.findIndex(({ type }) => type === 'Filters'));
    assert.equal(lr.some(({ type }) => type === action), false);
    for (const language of ['zh-HK', 'en']) {
      locale = language;
      titleButton(lr).onPress();
      await new Promise(setImmediate);
      assert.equal(titleButton(lr).accessibilityState.selected, false);
      lr.find(({ type }) => type === 'Filters').props.onSelect('614');
      lr = render(LightRailStationServices, lrProps, lrState);
      assert.equal(headingProps(lr).identity, undefined, 'Changing route clears the selected direction');
      chooseDirection(lr, '1');
      lr = render(LightRailStationServices, lrProps, lrState);
      assert.deepEqual(headingProps(lr).identity, lr614);
      assert.equal(titleButton(lr).accessibilityState.selected, true);
      assert.ok(titleButton(lr).accessibilityLabel.includes('614'));
      lr.find(({ type }) => type === 'Filters').props.onSelect('610');
      lr = render(LightRailStationServices, lrProps, lrState);
      assert.equal(headingProps(lr).identity, undefined, 'Changing route clears the selected direction');
      chooseDirection(lr, '1');
      lr = render(LightRailStationServices, lrProps, lrState);
      assert.equal(titleButton(lr).accessibilityState.selected, false);
      titleButton(lr).onPress();
      await new Promise(setImmediate);
      assert.equal(titleButton(lr).accessibilityState.selected, true);
    }
    for (const route of ['705', '706']) {
      const fromSaved = render(LightRailStationServices, { station: findLightRailStop('430'), initialRoute: route });
      assert.equal(fromSaved.find(({ type }) => type === 'LightRailNextTrains').props.selectedRoute, route);
    }
    const invalidLr = render(LightRailStationServices, { station: findLightRailStop('250'), initialRoute: '610' });
    assert.equal(invalidLr.find(({ type }) => type === 'LightRailNextTrains').props.selectedRoute, undefined);
    assert.equal(headingProps(invalidLr).identity, undefined);
    const routeStops = render(LightRailRouteStops, { route: findLightRailRoute('610') });
    const stationRow = routeStops.find(({ props }) => props?.entry?.id === '380');
    render(stationRow.type, stationRow.props).find(({ type }) => type === 'Pressable').props.onPress();
    assert.deepEqual(opened.at(-1), repository.railwayFavoriteHref(lr610));

    // Follow the actual line/route list row into station parameters, including the independent add-Home intent.
    const originalParams = params;
    locale = 'zh-HK';
    const { MtrLineStations } = app.load('app/mtr/[kind]');
    const { findMtrLine } = app.load('mtr-static');
    const viewAllMtr = (tree) => tree.find(({ type }) => type.name === 'RailwayForecastHeading').props.onViewAll;
    const navigationWrites = writes;
    const navigationPins = await app.load('home-transport-pins').readHomePins();
    const navigationFavorites = await list();
    for (const intent of [undefined, 'add-home-transit']) {
      params = intent ? { intent } : {};
      for (const [pattern, expectedDirection] of [['UT', 'UP'], ['DT', 'DOWN']]) {
        const state = [];
        let list = render(MtrLineStations, { line: findMtrLine('TML') }, state);
        list.find(({ type }) => type === 'Filters').props.onSelect(pattern);
        list = render(MtrLineStations, { line: findMtrLine('TML') }, state);
        const row = list.find(({ props }) => props?.entry?.id === 'TIS');
        render(row.type, row.props).find(({ type }) => type === 'Pressable').props.onPress();
        assert.deepEqual(opened.at(-1), { pathname: '/mtr/[kind]', params: { kind: 'station', code: 'TIS', line: 'TML', direction: expectedDirection,
          ...(intent ? { intent } : {}) } });
        const savedParams = params;
        params = opened.at(-1).params;
        const detail = render(app.load('app/mtr/[kind]').default);
        const detailProps = detail.find(({ type }) => type === MtrNextTrains).props;
        assert.equal(detailProps.initialDirection, expectedDirection);
        const detailState = [];
        let stationView = render(MtrNextTrains, detailProps, detailState);
        assert.deepEqual(headingProps(stationView).identity, { mode: 'mtr', lineId: 'TML', stationId: 'TIS', directionId: expectedDirection });
        assert.equal(stationView.some(({ type }) => type === directionChoice), false);
        assert.ok(headingProps(stationView).context.includes(expectedDirection === 'UP' ? '屯門' : '烏溪沙'));
        viewAllMtr(stationView)();
        stationView = render(MtrNextTrains, detailProps, detailState);
        assert.equal(stationView.find(({ type }) => type === directionChoice).props.selected, expectedDirection);
        params = savedParams;
      }
      for (const direction of ['1', '2']) {
        const state = [];
        let list = render(LightRailRouteStops, { route: findLightRailRoute('751') }, state);
        list.find(({ type }) => type === 'Filters').props.onSelect(direction);
        list = render(LightRailRouteStops, { route: findLightRailRoute('751') }, state);
        const row = list.find(({ props }) => props?.entry?.id === '380');
        render(row.type, row.props).find(({ type }) => type === 'Pressable').props.onPress();
        assert.deepEqual(opened.at(-1), { pathname: '/light-rail/[kind]', params: { kind: 'stop', id: '380', route: '751', direction,
          ...(intent ? { intent } : {}) } });
        const savedParams = params;
        params = opened.at(-1).params;
        const root = render(app.load('app/light-rail/[kind]').default);
        assert.equal(root.find(({ type }) => type === LightRailStationServices).props.initialDirection, direction);
        params = savedParams;
      }
    }
    params = originalParams;
    for (const language of ['zh-HK', 'en']) {
      locale = language;
      for (const initialDirection of ['1', '2']) {
        const state = [];
        const props = { station: findLightRailStop('380'), initialRoute: '751', initialDirection };
        let inherited = render(LightRailStationServices, props, state);
        assert.equal(inherited.some(({ type }) => type === directionChoice || type === 'Filters'), false);
        assert.equal(headingProps(inherited).identity.directionId, initialDirection);
        assert.ok(headingProps(inherited).context.includes('751'));
        const forecast = inherited.find(({ type }) => type === 'LightRailNextTrains');
        assert.equal(forecast.props.directionService.directionId, initialDirection);
        forecast.props.onViewAll();
        inherited = render(LightRailStationServices, props, state);
        assert.equal(inherited.find(({ type }) => type === directionChoice).props.selected, initialDirection);
        assert.equal(inherited.find(({ type }) => type === 'LightRailNextTrains').props.directionService, undefined);
        inherited.find(({ type }) => type === 'Filters').props.onSelect('610');
        inherited = render(LightRailStationServices, props, state);
        assert.equal(headingProps(inherited).identity, undefined, 'Changing route after View all clears old direction');
      }
      for (const props of [
        { station: findLightRailStop('380'), initialDirection: '1' },
        { station: findLightRailStop('550'), initialRoute: '751', initialDirection: '1' },
        { station: findLightRailStop('430'), initialRoute: '705', initialDirection: '2' },
      ]) {
        const invalid = render(LightRailStationServices, props);
        assert.equal(headingProps(invalid).identity, undefined);
        assert.equal(invalid.find(({ type }) => type === 'LightRailNextTrains').props.directionService, undefined);
      }
      const circular = render(LightRailStationServices, { station: findLightRailStop('430'), initialRoute: '705', initialDirection: 'loop' });
      assert.equal(headingProps(circular).identity.directionId, 'loop');
      assert.equal(circular.some(({ type }) => type === directionChoice), false);
    }
    assert.equal(writes, navigationWrites, 'Direction inheritance and View all never save, pin or convert a favorite');
    assert.deepEqual(await app.load('home-transport-pins').readHomePins(), navigationPins);
    assert.deepEqual(await list(), navigationFavorites);
    locale = 'zh-HK';
    const directProps = { station: findMtrStation('TIS'), initialLine: 'TML', initialDirection: 'DOWN' };
    const directState = [];
    let direct = render(MtrNextTrains, directProps, directState);
    assert.equal(titleButton(direct).accessibilityState.selected, false);
    titleButton(direct).onPress();
    await new Promise(setImmediate);
    direct = render(MtrNextTrains, directProps, directState);
    assert.equal(titleButton(direct).accessibilityState.selected, true);
    assert.ok((await list()).some(({ lineId, stationId, directionId }) => lineId === 'TML' && stationId === 'TIS' && directionId === 'DOWN'));
    titleButton(direct).onPress();
    await new Promise(setImmediate);
    assert.equal(titleButton(render(MtrNextTrains, directProps, directState)).accessibilityState.selected, false);

    // Missing static records retain readable snapshots and are removable, never navigable.
    await db.runAsync(`INSERT INTO railway_favorites VALUES ('mtr', 'REMOVED', 'ADM', 'UP', '舊路線', 'Old line', '金鐘', 'Admiralty', 1, 1)`);
    app.close();
    const persisted = loadApp(file);
    const restartItems = await persisted.load('railway-favorites').listRailwayFavorites();
    assert.equal(restartItems.length, 8);
    assert.equal(persisted.load('railway-favorites').railwayFavoriteHref(restartItems.at(-1)), undefined);
    assert.deepEqual(await persisted.load('bus-favorites').readBusFavorites(), oldBus);
    persisted.close();
    const backup = join(scratch, 'railway-backup.db');
    copyFileSync(file, backup);

    const reopened = loadApp(file, { stubs });
    // Language stubs only need the shared i18n module; both loaders use the same static catalogue.
    const newHooks = reopened.load('railway-favorite-hooks');
    await newHooks.loadRailwayFavorites();
    let busItems = oldBus;
    let busStatus = 'ready';
    stubs['@/bus-favorite-hooks'] = {
      useBusFavorites: () => ({ items: busItems, status: busStatus }),
      useUnavailableFavorites: () => new Set(),
    };
    const { SavedRailways, SavedBuses, SavedFacilities, SavedMinibuses, TransportFavoriteActions, default: SavedScreen } = reopened.load('app/(tabs)/saved');
    stubs['@/components/saved-bus-ui'].HomeFavoriteBus = 'HomeFavoriteBus';
    stubs['@/components/home-ui'] = Object.fromEntries(['FeaturedCard', 'HomeHero', 'HomeLink', 'HomeSection', 'QuickLinkCard'].map((name) => [name, name]));
    stubs['@/components/weather-warning-ui'] = { WeatherWarningLink: 'WeatherWarningLink' };
    stubs['@/explore-place-images'] = { getExplorePhoto: () => undefined };
    stubs['../../../assets/home/west-kowloon.jpg'] = 'fixture-image';
    let homeRailwayOverride;
    stubs['@/railway-favorite-hooks'] = {
      ...newHooks,
      useRailwayFavorites: () => homeRailwayOverride ?? newHooks.useRailwayFavorites(),
    };
    const minibus = {
      mode: 'gmb', id: '2009246:2:3:10', routeId: 2009246, routeSeq: 2, stopSeq: 3, stopId: 10,
      region: 'KLN', routeCode: '2', stopName: { 'zh-HK': '上車站', en: 'Boarding stop' },
      destination: { 'zh-HK': '黃埔', en: 'Whampoa' },
    };
    const gmbStore = reopened.load('gmb-favorites');
    await gmbStore.setGmbFavorite(minibus, true);
    const HomeScreen = reopened.load('app/(tabs)/index').default;
    const hasAddTransport = (tree) => tree.some(({ type, props }) =>
      type === 'HomeLink' && props.href?.pathname === '/transport' && props.href.params?.intent === 'add-home-transit' && props.label === copy().home.addFrequentRoute);
    const { FavoriteBusRow: RealFavoriteBusRow } = reopened.load('components/saved-bus-ui');
    for (const language of ['zh-HK', 'en']) {
      locale = language;
      homeRailwayOverride = { status: 'ready', items: [], operations: new Map() };
      const pinStore = reopened.load('home-transport-pins');
      const busPin = { mode: 'bus', id: oldBus[0].id };
      const railItems = newHooks.useRailwayFavorites().items;
      const islFavorite = railItems.find(({ id }) => id === repository.railwayFavoriteId(isl));
      const lrFavorite = railItems.find(({ id }) => id === repository.railwayFavoriteId(lr610));
      // Render the real Home/Saved list JSX with a legacy save and both explicit directions
      // at the same station. They must remain three distinct children, with no dropped record.
      const originalRailwayHook = newHooks.useRailwayFavorites;
      const originalPinHook = pinStore.useHomePins;
      const previousOverride = homeRailwayOverride;
      try {
        for (const [favorite, directions] of [[islFavorite, [undefined, 'UP', 'DOWN']], [lrFavorite, [undefined, '1', '2']]]) {
          const mixed = directions.map((directionId) => {
            const identity = { ...favorite, directionId };
            return { ...identity, id: repository.railwayFavoriteId(identity) };
          });
          const snapshot = { status: 'ready', items: mixed, operations: new Map() };
          homeRailwayOverride = snapshot;
          newHooks.useRailwayFavorites = () => snapshot;
          pinStore.useHomePins = () => ({ status: 'ready', pins: mixed });
          const homeCards = render(HomeScreen).filter(({ type }) => type.name === 'HomeFavoriteRailway');
          assert.deepEqual(homeCards.map(({ key }) => key), mixed.map(pinStore.homePinKey));
          assert.deepEqual(homeCards.map(({ props }) => props.favorite.directionId), directions);
          const savedCards = render(SavedRailways).filter(({ type, key }) => type === 'View' && mixed.some(({ id }) => id === key));
          assert.deepEqual(savedCards.map(({ key }) => key), mixed.map(({ id }) => id));
          assert.equal(new Set(homeCards.map(({ key }) => key)).size, 3);
          assert.equal(new Set(savedCards.map(({ key }) => key)).size, 3);
        }
      } finally {
        newHooks.useRailwayFavorites = originalRailwayHook;
        pinStore.useHomePins = originalPinHook;
        homeRailwayOverride = previousOverride;
      }
      const scenarios = [
        { buses: oldBus, rails: [], order: [busPin], expected: [oldBus[0]] },
        { buses: [], rails: [islFavorite], order: [isl], expected: [islFavorite] },
        { buses: [], rails: [lrFavorite], order: [lr610], expected: [lrFavorite] },
        { buses: oldBus, rails: railItems, order: [lr610, busPin, isl], expected: [lrFavorite, oldBus[0], islFavorite] },
        { buses: oldBus, rails: railItems, order: [minibus, busPin, isl], expected: [minibus, oldBus[0], islFavorite] },
        { buses: oldBus, rails: railItems, order: [], expected: [] },
      ];
      for (const { buses, rails, order, expected } of scenarios) {
        for (const pin of await pinStore.readHomePins()) await pinStore.changeHomePin({ type: 'unpin', pin });
        for (const pin of order) assert.equal(await pinStore.changeHomePin({ type: 'pin', pin }), 'ok');
        busItems = buses;
        homeRailwayOverride = { status: 'ready', items: rails, operations: new Map() };
        const tree = render(HomeScreen);
        const cards = tree.filter(({ type }) => type === 'HomeFavoriteBus' || ['HomeFavoriteRailway', 'HomeFavoriteGmb'].includes(type.name));
        assert.deepEqual(cards.map(({ props }) => props.favorite), expected, 'Home follows the persisted order across transport types');
        assert.equal(tree.some(({ type, props }) => type === 'EmptyState' && props.title === copy().homePins.empty), expected.length === 0);
        assert.ok(tree.some(({ type, props }) => type === 'HomeSection' && props.action?.href === '/saved?category=all'));
        assert.equal(hasAddTransport(tree), expected.length < pinStore.homeTransportLimit);
      }
      busItems = oldBus;
      homeRailwayOverride = undefined;
      for (const pin of [lr610, busPin, isl]) await pinStore.changeHomePin({ type: 'pin', pin });
      const renderActions = (pin, extras = {}) => render(TransportFavoriteActions, {
        pin, onRemove: async () => {}, ...extras,
      });
      const action = (tree, label) => tree.find(({ type, props }) => type === 'Pressable' && props.accessibilityLabel === label);
      const showMenu = (tree) => {
        action(tree, copy().saved.moreActions).props.onPress();
        return actionSheets.at(-1);
      };
      const first = renderActions(lr610);
      const middle = renderActions(busPin);
      const last = renderActions(isl);
      const menuLabels = language === 'en'
        ? ['Move up', 'Move down', 'Remove from saved', 'Cancel']
        : ['上移', '下移', '取消收藏', '取消'];
      const navBeforeActions = opened.length;
      for (const [tree, blocked] of [[first, [0]], [middle, []], [last, [1]]]) {
        assert.deepEqual(tree.filter(({ type }) => type === 'Pressable').map(({ props }) => props.accessibilityLabel),
          [copy().busFavorites.unpin, copy().saved.moreActions]);
        assert.ok(tree.some(({ type, props }) => type === 'Icon' && props.name === 'pin.fill'));
        assert.equal(tree.some(({ type }) => type === 'AppText'), false, 'Pinned actions use the filled icon without a duplicate label');
        for (const { props } of tree.filter(({ type }) => type === 'Pressable')) {
          const style = Object.assign({}, ...props.style({ pressed: false }).filter(Boolean));
          assert(style.minWidth >= 44 && style.minHeight >= 44);
          assert.equal(style.backgroundColor, undefined);
        }
        const menu = showMenu(tree);
        const menuCount = actionSheets.length;
        showMenu(tree);
        assert.equal(actionSheets.length, menuCount, 'A second tap does not stack another menu');
        assert.deepEqual(menu.options.options, menuLabels);
        assert.deepEqual(menu.options.disabledButtonIndices, blocked);
        assert.equal(menu.options.destructiveButtonIndex, 2);
        if (blocked.length) menu.choose(blocked[0]); else menu.choose(menu.options.cancelButtonIndex);
        await new Promise(setImmediate);
        assert.deepEqual(await pinStore.readHomePins(), [lr610, busPin, isl], 'Disabled moves and cancelling the menu are inert');
      }
      showMenu(middle).choose(0);
      await new Promise(setImmediate);
      assert.deepEqual(await pinStore.readHomePins(), [busPin, lr610, isl]);

      const pinLabel = language === 'en' ? 'Pin to Home' : '置頂首頁';
      for (const pin of [busPin, eal, lr614]) {
        const wasPinned = pin === busPin;
        if (wasPinned) await pinStore.changeHomePin({ type: 'unpin', pin });
        const labeled = action(renderActions(pin), pinLabel);
        assert.deepEqual(labeled.props.children.map(({ type }) => type), ['Icon', 'AppText']);
        assert.equal(labeled.props.children[0].props.name, 'pin');
        assert.equal(labeled.props.children[1].props.children, pinLabel);
        const style = Object.assign({}, ...labeled.props.style({ pressed: false }).filter(Boolean));
        assert(style.minWidth >= 44 && style.minHeight >= 44);
        assert.equal(style.flexDirection, 'row');
        cardWidth = 360;
        const narrow = action(renderActions(pin), pinLabel);
        assert.ok(elements(narrow).some(({ type, props }) => type === 'Icon' && props.name === 'pin'));
        assert.equal(elements(narrow).some(({ type }) => type === 'AppText'), false);
        cardWidth = 402;
        if (wasPinned) {
          await pinStore.changeHomePin({ type: 'pin', pin });
          await pinStore.changeHomePin({ type: 'move', pin, step: -1 });
          await pinStore.changeHomePin({ type: 'move', pin, step: -1 });
        }
      }
      await pinStore.changeHomePin({ type: 'pin', pin: minibus });
      const fourth = renderActions(eal);
      action(fourth, pinLabel).props.onPress();
      await new Promise(setImmediate);
      assert.deepEqual(pinAlerts.at(-1), [copy().homePins.limitTitle, copy().busFavorites.pinLimit(4)]);
      assert.deepEqual(await pinStore.readHomePins(), [busPin, lr610, isl, { mode: 'gmb', id: minibus.id }]);
      await pinStore.changeHomePin({ type: 'unpin', pin: minibus });
      fontScale = 2.5;
      const large = renderActions(eal);
      assert.ok(action(large, pinLabel));
      assert.ok(action(large, copy().saved.moreActions));
      assert.equal(large.some(({ type }) => type === 'AppText'), false, 'Largest font uses labeled icons, with no text to clip');
      const menu = showMenu(large);
      assert.deepEqual(menu.options.options, menuLabels.slice(2));
      menu.choose(menu.options.cancelButtonIndex);
      fontScale = 1;
      action(renderActions(isl), copy().busFavorites.unpin).props.onPress();
      await new Promise(setImmediate);
      assert.deepEqual(await pinStore.readHomePins(), [busPin, lr610]);
      assert.equal(hasAddTransport(render(HomeScreen)), true);
      assert.ok(newHooks.useRailwayFavorites().items.some(({ id }) => id === islFavorite.id));
      action(renderActions(isl), pinLabel).props.onPress();
      await new Promise(setImmediate);
      assert.deepEqual(await pinStore.readHomePins(), [busPin, lr610, isl]);
      assert.equal(hasAddTransport(render(HomeScreen)), true);
      assert.equal(opened.length, navBeforeActions, 'Compact actions must not navigate');

      const savedBusTree = render(SavedBuses, { emptyTitle: copy().saved.empty.buses });
      const savedBusRow = savedBusTree.find(({ type }) => type === 'FavoriteBusRow');
      assert.equal(savedBusRow.props.compact, true);
      const busCardLine = savedBusTree.find(({ props }) => Array.isArray(props?.children)
        && props.children.some((child) => child?.type === TransportFavoriteActions));
      const [busBody, busActions] = busCardLine.props.children;
      assert.equal(busBody.props.children, savedBusRow);
      assert.equal(busActions.type, TransportFavoriteActions);
      const busLink = render(RealFavoriteBusRow, savedBusRow.props)[0];
      assert.equal(busLink.type, 'Pressable');
      assert.equal(elements(busLink).some(({ type }) => type === TransportFavoriteActions), false);
      busLink.props.onPress();
      assert.equal(opened.at(-1).pathname, '/bus/eta');
      for (const pin of await pinStore.readHomePins()) await pinStore.changeHomePin({ type: 'unpin', pin });
      for (const empty of [false, true]) {
        busItems = empty ? [] : oldBus;
        for (const status of ['ready', 'loading', 'error']) {
          busStatus = status;
          const buses = render(SavedBuses, { emptyTitle: copy().saved.empty.buses });
          assert.ok(buses.some(({ type, props }) => type === 'AppText' && props.accessibilityRole === 'header'
            && props.children === (language === 'en' ? 'Favorite buses' : '常用巴士')));
          assert.equal(buses.some(({ type }) => type === 'FavoriteAction' || type === 'Pressable'), false);
          assert.equal(buses.filter(({ type }) => type === 'FavoriteBusRow').length, status === 'ready' && !empty ? oldBus.length : 0);
          if (status === 'ready' && empty) {
            assert.ok(buses.some(({ type, props }) => type === 'EmptyState' && props.title === copy().saved.empty.buses));
            assert.equal(buses[0].props.children.filter(Boolean).flat().length, 2, 'Empty section only renders the heading and its empty state');
          }
        }
      }
      const minibusCard = render(SavedMinibuses);
      const exactLink = { pathname: '/minibus/[id]', params: { id: '2009246', routeSeq: '2', stopSeq: '3', stopId: '10' } };
      const minibusLink = minibusCard.find(({ type }) => type === 'Pressable');
      assert.ok(minibusLink.props.accessibilityLabel.includes(minibus.stopName[locale]));
      minibusLink.props.onPress();
      assert.deepEqual(opened.at(-1), exactLink);
      assert.equal(minibusCard.find(({ type }) => type === TransportFavoriteActions).props.pin.id, minibus.id);

      busItems = oldBus; busStatus = 'ready';
      for (const category of ['all', 'buses', 'mtr', 'lightRail', 'minibus', 'ferry', 'tram', 'places']) {
        params = { category };
        const rootTree = render(SavedScreen);
        assert.equal(rootTree.find(({ type }) => type === 'Filters').props.horizontal, true);
        for (const region of rootTree.filter(({ type }) => type === 'TabSwipeRegion')) {
          assert.ok(!elements(region).some(({ type }) => type === 'Filters'));
        }
        assert.deepEqual(rootTree.find(({ type }) => type === 'Filters').props.options.map(([key]) => key),
          ['all', 'buses', 'mtr', 'lightRail', 'minibus', 'ferry', 'tram', 'places']);
        assert.equal(rootTree.some(({ type }) => type === SavedBuses), ['all', 'buses'].includes(category));
        assert.equal(rootTree.some(({ type }) => type === SavedFacilities), ['all', 'places'].includes(category));
        assert.equal(rootTree.some(({ type }) => type === SavedMinibuses), ['all', 'minibus'].includes(category));
        const railSection = rootTree.find(({ type }) => type === SavedRailways);
        assert.equal(!!railSection, ['all', 'mtr', 'lightRail'].includes(category));
        if (!railSection) continue;
        const rows = render(SavedRailways, railSection.props);
        const active = newHooks.useRailwayFavorites().items.filter((item) => !railSection.props.mode || item.mode === railSection.props.mode);
        assert.equal(rows.filter(({ type }) => type === TransportFavoriteActions).length, active.length);
        assert.ok(hasText(rows, copy().railwayFavorites.title));
        if (category === 'all') {
          assert.ok(hasText(rows, copy().railwayFavorites.unavailable));
          const names = rows.filter(({ type, props }) => type === 'AppText' && props.variant === 'homeCardTitle').map(({ props }) => props.children);
          assert.deepEqual(names, active.map((item) => item.mode === 'mtr'
            ? (repository.resolveRailwayService(item)?.line ?? item.lineSnapshot)[language === 'en' ? 'en' : 'zh']
            : copy().lightRail.route(item.lineId)));
          const clickable = rows.filter(({ type, props }) => type === 'Pressable' && !props.accessibilityLabel);
          for (const body of clickable) {
            assert.equal(elements(body).some(({ type }) => type === TransportFavoriteActions), false);
            assert.ok(rows.some(({ props }) => Array.isArray(props?.children) && props.children[0] === body
              && props.children[1]?.type === TransportFavoriteActions));
          }
          assert.equal(clickable.length, active.length - 1);
          clickable.forEach((row) => row.props.onPress());
          assert.deepEqual(opened.slice(-clickable.length), active.filter((item) => repository.railwayFavoriteHref(item)).map(repository.railwayFavoriteHref));
        }
      }
    }
    homeRailwayOverride = undefined;
    const removedFromHome = newHooks.useRailwayFavorites().items[0];
    const reopenedPins = reopened.load('home-transport-pins');
    const remainingPins = [{ mode: 'bus', id: oldBus[0].id }, { mode: 'gmb', id: minibus.id }];
    for (const pin of remainingPins) assert.equal(await reopenedPins.changeHomePin({ type: 'pin', pin }), 'ok');
    await reopenedPins.changeHomePin({ type: 'pin', pin: removedFromHome });
    assert.equal(hasAddTransport(render(HomeScreen)), true);
    assert.equal(render(HomeScreen).some(({ type, props }) => type.name === 'HomeFavoriteRailway' && props.favorite.id === removedFromHome.id), true);
    const railCardActions = render(SavedRailways).find(({ type, props }) => type === TransportFavoriteActions && props.pin.id === removedFromHome.id);
    const more = render(TransportFavoriteActions, railCardActions.props)
      .find(({ props }) => props?.accessibilityLabel === copy().saved.moreActions);
    const beforeRemoval = opened.length;
    more.props.onPress();
    const pinnedRemoveMenu = actionSheets.at(-1);
    pinnedRemoveMenu.choose(pinnedRemoveMenu.options.destructiveButtonIndex);
    await new Promise(setImmediate);
    assert.equal(opened.length, beforeRemoval);
    assert.deepEqual(await reopenedPins.readHomePins(), remainingPins);
    assert.equal(hasAddTransport(render(HomeScreen)), true);
    assert.equal(render(HomeScreen).some(({ type, props }) => type.name === 'HomeFavoriteRailway' && props.favorite.id === removedFromHome.id), false);
    await newHooks.useRailwayFavorite(removedFromHome).onPress();
    assert.equal(render(HomeScreen).some(({ type, props }) => type.name === 'HomeFavoriteRailway' && props.favorite.id === removedFromHome.id), false, 'Re-saving does not pin');
    // Category selection stays in the existing tab's route params.
    params = { category: 'mtr' };
    const beforeDetail = render(SavedScreen);
    beforeDetail.find(({ type }) => type === 'Filters').props.onSelect('lightRail');
    assert.equal(params.category, 'lightRail');
    const station = render(SavedRailways, { mode: 'mtr' }).find(({ type, props }) => type === 'Pressable' && !props.accessibilityLabel);
    station.props.onPress();
    const afterDetail = render(SavedScreen);
    assert.equal(afterDetail.find(({ type }) => type === 'Filters').props.selected, 'lightRail');
    const removed = pair('mtr', 'REMOVED', 'ADM');
    const unavailableRemove = render(SavedRailways).find(({ type, props }) => type === TransportFavoriteActions && props.pin.id === repository.railwayFavoriteId(removed));
    const unavailableActions = render(TransportFavoriteActions, unavailableRemove.props);
    assert.equal(unavailableActions.filter(({ type }) => type === 'Pressable').length, 1);
    unavailableActions.find(({ type }) => type === 'Pressable').props.onPress();
    const removeMenu = actionSheets.at(-1);
    removeMenu.choose(removeMenu.options.destructiveButtonIndex);
    await new Promise(setImmediate);
    await new Promise(setImmediate);
    assert.equal(newHooks.useRailwayFavorites().items.length, 7);
    for (const item of [...newHooks.useRailwayFavorites().items]) await newHooks.removeSavedRailway(item);
    assert.ok(hasText(render(SavedRailways), copy().railwayFavorites.empty));
    for (const identity of [isl, lr610]) {
      await newHooks.useRailwayFavorite(identity).onPress();
      const only = render(SavedRailways, { mode: identity.mode });
      assert.equal(only.filter(({ type, props }) => type === 'AppText' && props.variant === 'homeCardTitle').length, 1);
      assert.ok(hasText(render(SavedRailways, { mode: identity.mode === 'mtr' ? 'light_rail' : 'mtr' }), copy().railwayFavorites.empty));
      await newHooks.removeSavedRailway(identity);
    }
    assert.deepEqual(await reopened.load('bus-favorites').readBusFavorites(), oldBus);
    reopened.close();
    const restored = loadApp(backup);
    assert.deepEqual(await restored.load('railway-favorites').listRailwayFavorites(), restartItems);
    restored.close();
    assertV7DataPreserved(file, oldData);
  } finally { app.close(); }
  console.log('PASS: SQLite v8→v9 rollback / old-data preservation, railway pair identities, loops, deduplication, write/read failures, restart / backup copy, bilingual Saved filters, Home bus pins and detail context');
}

async function testHomePinMigration() {
  const bus = (id) => ({ mode: 'bus', id });
  const [mtr, lightRail, olderRail] = [
    { mode: 'mtr', lineId: 'EAL', stationId: 'ADM' },
    { mode: 'light_rail', lineId: '610', stationId: '380' },
    { mode: 'mtr', lineId: 'ISL', stationId: 'ADM' },
  ];
  const expected = [[lightRail, mtr], [bus('B'), lightRail, mtr], [bus('B'), bus('A'), lightRail], [bus('B'), bus('A'), bus('C')]];
  for (const [count, order] of expected.entries()) {
    const file = join(scratch, `pins-v9-${count}.db`);
    const seed = new DatabaseSync(file);
    seed.exec(sqlFromSource.slice(0, 9).join('\n'));
    const insertBus = seed.prepare(`INSERT INTO bus_favorites (id, source, route_number, direction, stop_id, stop_seq,
      repeated_stop, station_zh, station_en, destination_zh, destination_en, created_at, updated_at, pin_order)
      VALUES (?, 'citybus', '1', 'outbound', '000001', 1, 0, '站', 'Stop', '終點', 'Destination', 1, 1, ?)`);
    const legacyRanks = count === 1 ? { B: 2 } : count === 2 ? { B: 1, A: 3 } : count === 3 ? { B: 1, A: 2, C: 3 } : {};
    for (const id of ['A', 'B', 'C']) insertBus.run(id, legacyRanks[id] ?? null);
    const insertRail = seed.prepare(`INSERT INTO railway_favorites VALUES (?, ?, ?, '路線', 'Route', '站', 'Station', ?, 1)`);
    for (const [pin, time] of [[olderRail, 2], [mtr, 3], [lightRail, 3]]) insertRail.run(pin.mode, pin.lineId, pin.stationId, time);
    const before = ['bus_favorites', 'railway_favorites'].map((table) => seed.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
    seed.close();

    if (count === 1) {
      const failure = loadApp(file, { failAfterV10: true });
      await assert.rejects(failure.load('database').getDatabase(), /v10 DDL/);
      const rolledBack = new DatabaseSync(file);
      assert.equal(version(rolledBack), 9);
      assert.equal(rolledBack.prepare("SELECT name FROM sqlite_schema WHERE name = 'home_transport_pins'").get(), undefined);
      rolledBack.close();
    }
    const migrated = loadApp(file);
    const store = migrated.load('home-transport-pins');
    assert.deepEqual(await store.readHomePins(), order);
    const db = new DatabaseSync(file);
    assert.equal(version(db), 19);
    assert.deepEqual(['bus_favorites', 'railway_favorites'].map((table) => legacyColumns(db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all())), before);
    db.close();
    if (count === 1) {
      assert.equal(await store.changeHomePin({ type: 'pin', pin: lightRail }), 'ok');
      const results = await Promise.all([bus('C'), olderRail].map((pin) => store.changeHomePin({ type: 'pin', pin })));
      assert.deepEqual(results, ['ok', 'limit']);
      await store.changeHomePin({ type: 'unpin', pin: bus('C') });
      assert.deepEqual(await store.readHomePins(), order, 'A fourth pin cannot replace an existing pin');
      await store.changeHomePin({ type: 'move', pin: lightRail, step: -1 });
      await store.changeHomePin({ type: 'move', pin: bus('B'), step: 1 });
      assert.deepEqual(await store.readHomePins(), [lightRail, mtr, bus('B')]);
      await store.changeHomePin({ type: 'unpin', pin: lightRail });
      assert.equal((await migrated.load('railway-favorites').listRailwayFavorites()).length, 3);
      await store.changeHomePin({ type: 'pin', pin: lightRail });
      await migrated.load('bus-favorites').writeBusFavorites({ type: 'remove', id: 'B' });
      await migrated.load('railway-favorites').setRailwayFavorite(mtr, false);
      assert.deepEqual(await store.readHomePins(), [lightRail]);
      assert.equal(await store.changeHomePin({ type: 'pin', pin: bus('missing') }), 'ok');
      assert.deepEqual(await store.readHomePins(), [lightRail], 'Only saved services can be pinned');
    }
    migrated.close();
    const reopened = loadApp(file);
    assert.deepEqual(await reopened.load('home-transport-pins').readHomePins(), count === 1 ? [lightRail] : order);
    reopened.close();
  }
  console.log('PASS: v9→v10 rollback, zero-to-three legacy bus pins, deterministic railway fill, shared limit, cross-mode order, removal and restart');
}

async function testMinibusV11Migration() {
  const fixture = require('./fixtures/gmb-api.json');
  const modes = ['bus', 'mtr', 'light_rail'];
  for (const orphanMode of modes) {
    const file = join(scratch, `pins-v10-${orphanMode}.db`);
    const seed = new DatabaseSync(file);
    seed.exec(sqlFromSource.slice(0, 10).join('\n'));
    seed.exec(`
      INSERT INTO bus_favorites (id, source, route_number, direction, stop_id, stop_seq, repeated_stop,
        station_zh, station_en, destination_zh, destination_en, created_at, updated_at)
        VALUES ('B', 'citybus', '1', 'outbound', '000001', 1, 0, '站', 'Stop', '終點', 'Destination', 1, 1);
      INSERT INTO railway_favorites VALUES ('mtr', 'EAL', 'ADM', '路線', 'Route', '站', 'Station', 2, 2);
      INSERT INTO railway_favorites VALUES ('light_rail', '610', '380', '路線', 'Route', '站', 'Station', 3, 3);
    `);
    const values = [
      { mode: 'bus', id: 'B' },
      { mode: 'mtr', lineId: 'EAL', stationId: 'ADM' },
      { mode: 'light_rail', lineId: '610', stationId: '380' },
    ];
    const valid = values.toReversed().filter(({ mode }) => mode !== orphanMode);
    const orphan = orphanMode === 'bus' ? { mode: orphanMode, id: 'missing' }
      : { mode: orphanMode, lineId: 'missing', stationId: 'unknown' };
    const v10Write = seed.prepare('INSERT INTO home_transport_pins (position, mode, bus_id, line_id, station_id) VALUES (?, ?, ?, ?, ?)');
    [valid[0], orphan, valid[1]].forEach((pin, index) => v10Write.run(index + 1, pin.mode, pin.id ?? null, pin.lineId ?? null, pin.stationId ?? null));
    const preserved = ['bus_favorites', 'railway_favorites'];
    const readOriginal = (db) => preserved.map((table) => legacyColumns(db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()));
    const original = readOriginal(seed);
    const oldPins = seed.prepare('SELECT * FROM home_transport_pins ORDER BY position').all();
    seed.close();

    let failFavoriteRead = false;
    const app = loadApp(file, {
      failAfterV11: true,
      stubs: { react: { useEffect() {}, useSyncExternalStore: (_subscribe, snapshot) => snapshot() } },
      beforeQuery(sql) {
        if (failFavoriteRead && sql.startsWith('SELECT * FROM gmb_favorites')) {
          throw new Error('Injected minibus favorite readback failure');
        }
      },
    });
    try {
      await assert.rejects(app.load('database').getDatabase(), /v11 DDL/);
      const undone = new DatabaseSync(file);
      assert.equal(version(undone), 10);
      assert.deepEqual(undone.prepare('SELECT * FROM home_transport_pins ORDER BY position').all(), oldPins);
      assert.equal(undone.prepare("SELECT name FROM sqlite_schema WHERE name = 'home_pin_v11_orphans'").get(), undefined);
      undone.close();

      const store = app.load('home-transport-pins');
      const gmb = app.load('gmb-favorites');
      const { parseGmbRoutes, parseGmbRouteStops } = app.load('gmb-data');
      const bus = values[0];
      assert.deepEqual(await store.readHomePins(), valid);
      const database = await app.load('database').getDatabase();
      const check = new DatabaseSync(file);
      assert.equal(version(check), 19);
      assert.deepEqual(readOriginal(check), original);
      check.close();
      assert.deepEqual((await database.getAllAsync('SELECT position FROM home_transport_pins ORDER BY position')).map(({ position }) => position), [1, 2]);
      assert.deepEqual({ ...await database.getFirstAsync('SELECT * FROM home_pin_v11_orphans') },
        { previous_position: 2, mode: orphanMode, bus_id: orphan.id ?? null, line_id: orphan.lineId ?? null,
          station_id: orphan.stationId ?? null, reason: 'missing_favorite' });
      await assert.rejects(database.runAsync("INSERT INTO home_transport_pins (position, mode, bus_id) VALUES (3, 'bus', 'missing')"), /Missing home pin target/);
      await assert.rejects(database.runAsync("INSERT INTO home_transport_pins (position, mode, gmb_id) VALUES (3, 'gmb', 'missing')"), /Missing home pin target/);
      await assert.rejects(database.runAsync("INSERT INTO home_transport_pins (position, mode, line_id, station_id) VALUES (3, 'tram', '4003', '99304')"));
      await assert.rejects(database.runAsync("INSERT INTO home_transport_pins (position, mode, line_id, station_id) VALUES (3, 'ferry', '1', '2')"));
      await assert.rejects(database.runAsync('UPDATE home_transport_pins SET position = 3 WHERE position = 2'), /Replace home pins/);

      const routes = ['hki2', 'kln2', 'nt2'].flatMap((key) => {
        const { region } = fixture[key].data[0];
        return parseGmbRoutes(fixture[key].data, { region, routeCode: '2' });
      });
      const names = { tc: '站', sc: null, en: 'Stop' };
      const favorites = routes.map((route) => gmb.createGmbFavorite(route, route.directions[0],
        { routeId: route.routeId, routeSeq: route.directions[0].routeSeq, stopSeq: 1, stopId: 100, name: names }));
      const loop = parseGmbRouteStops(fixture.circular.data, routes[0].directions[0]);
      const first = loop.visits[0];
      const repeated = { ...first, stopSeq: first.stopSeq + 1 };
      const terminal = loop.visits.at(-1);
      const repeatFixture = [first, repeated, terminal];
      const { gmbBoardingVisit } = app.load('nearby-gmb');
      assert.equal(gmbBoardingVisit(first, repeatFixture), true);
      assert.equal(gmbBoardingVisit(repeated, repeatFixture), true);
      assert.equal(gmbBoardingVisit(terminal, repeatFixture), false);
      favorites.push(gmb.createGmbFavorite(routes[0], routes[0].directions[0], first));
      favorites.push(gmb.createGmbFavorite(routes[0], routes[0].directions[0], repeated));
      assert.equal(new Set(favorites.map(({ id }) => id)).size, favorites.length);
      assert(favorites.every(({ routeCode }) => routeCode === '2'));

      const [pin] = favorites;
      assert.equal(await gmb.setGmbFavorite({ ...pin, stopId: 101 }, true), 'failed');
      assert.equal(await gmb.setGmbFavorite({ ...pin, mode: 'tram' }, true), 'failed');
      failFavoriteRead = true;
      assert.equal(await gmb.setGmbFavorite(pin, true), 'failed');
      failFavoriteRead = false;
      assert.deepEqual(await gmb.listGmbFavorites(), [], 'A failed save does not leave a hidden favorite');
      assert.deepEqual(await Promise.all([...favorites, pin].map((favorite) => gmb.setGmbFavorite(favorite, true))),
        Array(favorites.length + 1).fill('ok'));
      assert.equal((await gmb.listGmbFavorites()).length, favorites.length);
      assert.deepEqual(await store.readHomePins(), valid, 'Saving never pins');
      assert.deepEqual(await Promise.all([
        store.changeHomePin({ type: 'pin', pin }),
        store.changeHomePin({ type: 'pin', pin }),
        store.changeHomePin({ type: 'pin', pin: favorites[1] }),
      ]), ['ok', 'ok', 'ok'], 'Rapid duplicate taps cannot take another slot or replace a pin');
      await store.changeHomePin({ type: 'unpin', pin: favorites[1] });
      assert.equal(await store.changeHomePin({ type: 'pin', pin: bus }), 'ok');
      if (!valid.some(({ mode }) => mode === 'bus')) await store.changeHomePin({ type: 'unpin', pin: bus });
      await assert.rejects(database.runAsync("INSERT INTO home_transport_pins (position, mode, gmb_id) VALUES (5, 'gmb', ?)", favorites[1].id));
      await store.changeHomePin({ type: 'move', pin, step: -1 });
      assert.deepEqual(await store.readHomePins(), [valid[0], { mode: 'gmb', id: pin.id }, valid[1]]);
      await store.changeHomePin({ type: 'unpin', pin });
      assert.equal((await gmb.listGmbFavorites()).length, favorites.length);
      await store.changeHomePin({ type: 'pin', pin });
      const pinned = await store.readHomePins();
      failFavoriteRead = true;
      assert.equal(await gmb.setGmbFavorite(pin, false), 'failed');
      failFavoriteRead = false;
      assert.deepEqual(await store.readHomePins(), pinned, 'Readback failure rolls back the minibus pin deletion');
      assert.ok((await gmb.listGmbFavorites()).some(({ id }) => id === pin.id));
      assert.deepEqual(store.useHomePins().pins.map(store.homePinKey), pinned.map(store.homePinKey),
        'Home retains the committed pin snapshot');
      assert.equal(gmb.useGmbFavorites().status, 'ready');
      assert.ok(gmb.useGmbFavorites().items.some(({ id }) => id === pin.id));
      assert.deepEqual(await Promise.all([
        gmb.setGmbFavorite(pin, false),
        store.changeHomePin({ type: 'pin', pin }),
      ]), ['ok', 'ok']);
      assert.deepEqual(await store.readHomePins(), valid, 'A queued re-pin cannot revive a deleted favorite');
      assert.deepEqual(store.useHomePins().pins, valid);
      assert.ok(!gmb.useGmbFavorites().items.some(({ id }) => id === pin.id));
      await store.changeHomePin({ type: 'pin', pin: favorites[1] });
      assert.equal((await database.getFirstAsync('PRAGMA integrity_check')).integrity_check, 'ok');
    } finally { app.close(); }
    const copy = join(scratch, `pins-v11-copy-${orphanMode}.db`);
    copyFileSync(file, copy);
    const reopened = loadApp(copy);
    assert.deepEqual((await reopened.load('home-transport-pins').readHomePins()).map(({ mode }) => mode), [...valid.map(({ mode }) => mode), 'gmb']);
    assert.equal((await reopened.load('gmb-favorites').listGmbFavorites()).length, 7);
    reopened.close();
  }
  console.log('PASS: v10→v11 rollback, orphan audit for all legacy modes, unchanged favorites, cross-mode cap/order, minibus visit identities and restored copy');
}

async function testPublishedV8Upgrade() {
  const published = execFileSync('git', ['show', 'v1.1.0:src/database.ts'], { cwd: root, encoding: 'utf8' });
  const schema = [...published.matchAll(/transaction\.execAsync\(`([^\x60]+)`\)/g)].map(match => match[1]);
  assert.equal(schema.length, 8);
  assert.deepEqual(sqlFromSource.slice(0, 8), schema);
  const source = join(scratch, 'released-v8.db');
  const working = join(scratch, 'restore-v8.db');
  const raw = new DatabaseSync(source);
  raw.exec(schema.join('\n'));
  assert.equal(version(raw), 8);
  raw.exec(`
    INSERT INTO user_settings VALUES (1, 'en');
    INSERT INTO bus_search_history VALUES ('B2', 'B2', NULL, 4);
    INSERT INTO facility_favorites VALUES ('lcsd-parks', 'park-035', '香港公園', 'Hong Kong Park', 'parks', 11, 11);
  `);
  raw.close();
  const v8Source = readFileSync(source);
  const v8App = loadApp(working);
  copyFileSync(source, working);
  const fixtureDb = new DatabaseSync(working);
  const put = fixtureDb.prepare(`INSERT INTO bus_favorites (id, source, route_number, nlb_route_id, stop_id,
    stop_seq, repeated_stop, station_zh, station_en, destination_zh, destination_en, created_at, updated_at, pin_order)
    VALUES (?, 'nlb', 'B2', '413', ?, ?, 0, '站', 'Stop', '總站', 'Terminus', ?, ?, ?)`);
  const bus = v8App.load('bus-favorites');
  v8App.close();
  const identity = (stopId, stopSeq) => bus.busFavoriteId({ source: 'nlb', number: 'B2', routeId: '413', stopId, stopSeq });
  const oldPins = [identity('214', 4), identity('215', 5)];
  put.run(oldPins[0], '214', 4, 2, 2, 1);
  put.run(oldPins[1], '215', 5, 1, 1, 3);
  put.run(identity('216', 6), '216', 6, 3, 3, null);
  const tables = ['user_settings','bus_search_history','bus_favorites','facility_favorites'];
  const select = (db) => tables.map((table) => legacyColumns(db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()));
  const before = select(fixtureDb);
  fixtureDb.close();
  const stagedV8 = join(scratch, 'v8-backup.db');
  copyFileSync(working, stagedV8);

  const injected = loadApp(working, { failAfterV11: true });
  await assert.rejects(injected.load('database').getDatabase(), /v11 DDL/);
  const rollback = new DatabaseSync(working);
  assert.equal(version(rollback), 8);
  assert.deepEqual(select(rollback), before);
  assert.equal(rollback.prepare("SELECT name FROM sqlite_schema WHERE name='gmb_favorites'").get(), undefined);
  rollback.close();

  for (const file of [working, stagedV8, working]) {
    const app = loadApp(file);
    await app.load('database').getDatabase();
    try {
      assert.deepEqual((await app.load('home-transport-pins').readHomePins()).map(pin => pin.id), oldPins);
      assert.equal((await app.load('bus-favorites').readBusFavorites()).length, 3);
      assert.deepEqual(await app.load('gmb-favorites').listGmbFavorites(), []);
      const after = new DatabaseSync(file);
      assert.equal(version(after), 19);
      assert.deepEqual(select(after), before);
      assert.equal(after.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      after.close();
    } finally { app.close(); }
  }
  assert.deepEqual(readFileSync(source), v8Source);
  console.log('PASS: exact v1.1.0 tagged v8 SQL fixture, v8 → v11, rollback, clean retry, repeat reopen and closed backup restore');
}

async function testV12FourPins() {
  const file = join(scratch, 'release-v11.db');
  const published = execFileSync('git', ['show', '675470d:src/database.ts'], { cwd: root, encoding: 'utf8' });
  const schema = [...published.matchAll(/transaction\.execAsync\(`([^\x60]+)`\)/g)].map((match) => match[1]);
  assert.equal(schema.length, 11);
  assert.deepEqual(sqlFromSource.slice(0, 11), schema, 'Historical release migrations remain unchanged');
  const seed = new DatabaseSync(file);
  seed.exec(schema.join('\n'));
  seed.exec(`
    INSERT INTO bus_favorites (id, source, route_number, direction, stop_id, stop_seq, repeated_stop,
      station_zh, station_en, destination_zh, destination_en, created_at, updated_at)
      VALUES ('bus', 'citybus', '1', 'outbound', '000001', 1, 0, '站', 'Stop', '總站', 'Terminus', 1, 1),
             ('extra', 'citybus', '2', 'outbound', '000002', 1, 0, '站', 'Stop', '總站', 'Terminus', 1, 1);
    INSERT INTO railway_favorites VALUES
      ('mtr', 'ISL', 'ADM', '港島綫', 'Island Line', '金鐘', 'Admiralty', 1, 1),
      ('light_rail', '610', '380', '610', '610', '洪水橋', 'Hung Shui Kiu', 1, 1);
    INSERT INTO gmb_favorites VALUES ( '2009246:2:3:10', 2009246, 2, 3, 10, 'KLN', '2', '站', 'Stop', '總站', 'Terminus', 1);
    INSERT INTO home_transport_pins (position, mode, bus_id) VALUES (1, 'bus', 'bus');
    INSERT INTO home_transport_pins (position, mode, line_id, station_id)
      VALUES (2, 'mtr', 'ISL', 'ADM'), (3, 'light_rail', '610', '380');
  `);
  const tables = seed.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all().map(({ name }) => name);
  const contents = (db) => tables.map((table) => legacyColumns(db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()));
  const before = contents(seed);
  const pins = [{ mode: 'bus', id: 'bus' }, { mode: 'mtr', lineId: 'ISL', stationId: 'ADM' },
    { mode: 'light_rail', lineId: '610', stationId: '380' }, { mode: 'gmb', id: '2009246:2:3:10' }];
  seed.close();
  const failing = loadApp(file, { failAfterV12: true });
  await assert.rejects(failing.load('database').getDatabase(), /v12 DDL/);
  const rollback = new DatabaseSync(file);
  assert.equal(version(rollback), 11);
  assert.deepEqual(contents(rollback), before);
  rollback.close();
  const upgraded = loadApp(file);
  const database = await upgraded.load('database').getDatabase();
  const check = new DatabaseSync(file);
  assert.equal(version(check), 19);
  assert.deepEqual(contents(check), before);
  check.close();
  const store = upgraded.load('home-transport-pins');
  assert.equal(store.homeTransportLimit, 4);
  assert.equal(await store.changeHomePin({ type: 'pin', pin: pins[3] }), 'ok');
  assert.deepEqual(await store.readHomePins(), pins);
  assert.equal(await store.changeHomePin({ type: 'pin', pin: { mode: 'bus', id: 'extra' } }), 'limit');
  await assert.rejects(database.runAsync("INSERT INTO home_transport_pins (position, mode, bus_id) VALUES (5, 'bus', 'extra')"), /CHECK/);
  await assert.rejects(database.runAsync("UPDATE home_transport_pins SET position = 5 WHERE position = 4"), /Replace home pins/);
  await store.changeHomePin({ type: 'move', pin: pins[3], step: -1 });
  const ordered = [pins[0], pins[1], pins[3], pins[2]];
  assert.deepEqual(await store.readHomePins(), ordered);
  upgraded.close();
  const restarted = loadApp(file);
  const restartStore = restarted.load('home-transport-pins');
  assert.deepEqual(await restartStore.readHomePins(), ordered);
  const gmb = restarted.load('gmb-favorites');
  const [savedMinibus] = await gmb.listGmbFavorites();
  assert.equal(await gmb.setGmbFavorite(savedMinibus, false), 'ok');
  assert.deepEqual(await restartStore.readHomePins(), pins.slice(0, 3));
  assert.equal(await restartStore.changeHomePin({ type: 'pin', pin: { mode: 'bus', id: 'extra' } }), 'ok');
  const final = new DatabaseSync(file);
  assert.equal(final.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  final.close();
  restarted.close();
  console.log('PASS: exact released v11 → v12, rollback, four mixed pins, fifth rejected, reorder, restart and delete release');
}

async function testHomeAddTransit() {
  const file = join(scratch, 'home-add-transit.db');
  let failPins = false;
  let failRead = false;
  let intent;
  let locale = 'zh-HK';
  let cursor = 0;
  let slots = [];
  const announcements = [];
  let app;
  const stubs = {
    '@/hkkf-preview': { hkkfPreviewEnabled: true },
    '@/tram-feature': { tramFeatureEnabled: true },
    react: {
      useRef(initial) { return slots[cursor++] ??= { current: initial }; },
      useState(initial) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
        return [slots[i], (value) => { slots[i] = value; }];
      },
      useEffect() {},
      useSyncExternalStore: (_subscribe, read) => read(),
    },
    'expo-router': { useLocalSearchParams: () => ({ intent }) },
    'react-native': { StyleSheet: { create: (value) => value }, View: 'View', Pressable: 'Pressable',
      AccessibilityInfo: { announceForAccessibility: (text) => announcements.push(text) } },
    '@/language': { useLanguage: () => ({ locale, copy: app.load('i18n').messages[locale] }) },
    '@/components/ui': { AppText: 'AppText', Icon: 'Icon' },
  };
  app = loadApp(file, { stubs, beforeQuery(sql) {
    if (failPins && sql.includes('INSERT INTO home_transport_pins')) throw Error('Pin failure');
    if (failRead && sql.includes('SELECT * FROM gmb_favorites')) throw Error('Readback failure');
  } });
  try {
    const bus = app.load('bus-favorite-hooks');
    const rail = app.load('railway-favorite-hooks');
    const gmb = app.load('gmb-favorites');
    const pins = app.load('home-transport-pins');
    const ui = app.load('components/home-transit-save');
    const busVisit = (stopSeq) => ({ target: { source: 'nlb', number: 'B2', routeId: '37', stopId: String(150 + stopSeq), stopSeq },
      station: { zh: '站', en: 'Stop' }, destination: { zh: '總站', en: 'Terminus' } });
    const services = [
      { mode: 'bus', visit: busVisit(1) },
      { mode: 'mtr', lineId: 'ISL', stationId: 'ADM', directionId: 'UP' },
      { mode: 'light_rail', lineId: '610', stationId: '380', directionId: '1' },
      { mode: 'gmb', id: '2009246:2:3:10', routeId: 2009246, routeSeq: 2, stopSeq: 3, stopId: 10,
        region: 'KLN', routeCode: '2', stopName: { 'zh-HK': '站', en: 'Stop' }, destination: { 'zh-HK': '總站', en: 'Terminus' } },
    ];
    const busId = app.load('bus-favorites').busFavoriteId;
    const identity = (service) => service.mode === 'bus' ? { mode: 'bus', id: busId(service.visit.target) }
      : service.mode === 'gmb' ? { mode: 'gmb', id: service.id } : service;
    const render = (service, saved, manualPin) => { cursor = 0; return ui.useHomeTransitSave(service, saved, manualPin); };

    for (const service of services) {
      slots = [];
      assert.equal(render(service, false).enabled, false);
      await render(service, false).save();
    }
    assert.deepEqual(await pins.readHomePins(), []);
    assert.deepEqual(await app.load('bus-favorites').readBusFavorites(), []);
    // Ordinary saves use the existing API and leave all Home slots empty.
    await bus.changeBusFavorites({ type: 'save', visit: services[0].visit });
    await app.load('railway-favorites').setRailwayFavorite(services[1], true);
    await app.load('railway-favorites').setRailwayFavorite(services[2], true);
    await gmb.setGmbFavorite(services[3], true);
    assert.deepEqual(await pins.readHomePins(), []);
    intent = 'add-home-transit';
    for (const [index, service] of services.entries()) {
      slots = [];
      if (index === 0) {
        const action = render(service, true);
        const shortcut = ui.HomeTransitPinAction({ action, saved: true });
        assert.equal(elements(shortcut).find(({ type }) => type === 'Pressable').props.accessibilityLabel,
          app.load('i18n').messages[locale].busFavorites.pin);
      }
      const action = render(service, true);
      await Promise.all([action.save(), action.save()]);
      assert.deepEqual(await pins.readHomePins(), services.slice(0, index + 1).map(identity));
      assert.equal(render(service, true).message, app.load('i18n').messages[locale].homeAddTransit.pinned);
    }
    for (const service of services) {
      if (service.mode === 'bus') await bus.changeBusFavorites({ type: 'remove', id: identity(service).id });
      else if (service.mode === 'gmb') await gmb.setGmbFavorite(service, false);
      else await app.load('railway-favorites').setRailwayFavorite(service, false);
    }
    assert.deepEqual(await pins.readHomePins(), []);
    for (const [index, service] of services.entries()) {
      slots = [];
      await render(service, false).save();
      assert.deepEqual(await pins.readHomePins(), services.slice(0, index + 1).map(identity));
      assert.equal(render(service, true).message, app.load('i18n').messages[locale].homeAddTransit.savedAndPinned);
    }
    const ordered = await pins.readHomePins();
    slots = [];
    await render(services[1], true).save();
    assert.deepEqual(await pins.readHomePins(), ordered);
    // A fifth save is successful while the bounded Home set remains intact.
    const fifth = { mode: 'bus', visit: busVisit(2) };
    slots = [];
    locale = 'en';
    await render(fifth, false).save();
    assert.equal(render(fifth, true).message, app.load('i18n').messages.en.homeAddTransit.full);
    assert.ok(bus.useBusFavorites().items.some(({ id }) => id === identity(fifth).id));
    assert.deepEqual(await pins.readHomePins(), ordered);
    await pins.changeHomePin({ type: 'unpin', pin: identity(services[3]) });
    // Two different concurrent adds contend for the fourth slot.
    const sixth = { mode: 'bus', visit: busVisit(3) };
    const results = await Promise.all([fifth, sixth].map(({ visit }) =>
      bus.changeBusFavorites({ type: 'save', visit, pinToHome: true })));
    assert.deepEqual(results, ['ok', 'limit']);
    assert.equal((await pins.readHomePins()).length, 4);
    await pins.changeHomePin({ type: 'unpin', pin: identity(fifth) });
    const beforePins = await pins.readHomePins();
    const failure = { mode: 'bus', visit: busVisit(4) };
    failPins = true;
    slots = [];
    await render(failure, false).save();
    failPins = false;
    assert.equal(render(failure, false).message, app.load('i18n').messages.en.busFavorites.saveError);
    assert.ok(!bus.useBusFavorites().items.some(({ id }) => id === identity(failure).id));
    assert.deepEqual(await pins.readHomePins(), beforePins);
    failPins = true;
    assert.equal(await rail.saveRailwayToHome({ mode: 'mtr', lineId: 'EAL', stationId: 'ADM', directionId: 'UP' }), 'failed');
    failPins = false;
    assert.ok(!(await app.load('railway-favorites').listRailwayFavorites()).some(({ lineId }) => lineId === 'EAL'));
    assert.deepEqual(await pins.readHomePins(), beforePins);
    failRead = true;
    assert.equal(await gmb.setGmbFavorite(services[3], true, true), 'failed');
    failRead = false;
    assert.deepEqual(await pins.readHomePins(), beforePins, 'Readback failure rolls back the pin');
    assert.equal(gmb.useGmbFavorites().items.length, 1);
    await rail.saveRailwayToHome(services[1]);
    assert.ok(rail.useRailwayFavorites().items.some(({ lineId }) => lineId === 'ISL'));
    intent = undefined;
    slots = [];
    assert.equal(render(failure, false).enabled, false);
    await render(failure, false).save();
    assert.deepEqual(await pins.readHomePins(), beforePins);
    assert.ok(announcements.includes(app.load('i18n').messages.en.homeAddTransit.full));
    const ferry = app.load('ferry-favorites');
    const outward = ferry.ferryFavorite(3, 'outbound');
    const inbound = ferry.ferryFavorite(3, 'inbound');
    slots = [];
    await render(outward, false, true).save();
    assert.ok(!ferry.useFerryFavorites().items.length, 'Without Home intent the combined save is unavailable before an ordinary save');
    await ferry.setFerryFavorite(outward, true);
    assert.deepEqual(await pins.readHomePins(), beforePins);
    const shortcut = ui.HomeTransitPinAction({ action: render(outward, true, true), saved: true });
    assert.equal(elements(shortcut).find(({ type }) => type === 'Pressable').props.accessibilityLabel,
      app.load('i18n').messages.en.busFavorites.pin);
    await render(outward, true, true).save();
    assert.equal((await pins.readHomePins()).at(-1).id, outward.id);
    await pins.changeHomePin({ type: 'unpin', pin: outward });
    assert.equal(ferry.useFerryFavorites().items.length, 1);
    slots = [];
    intent = 'add-home-transit';
    await render(inbound, false, true).save();
    assert.equal((await pins.readHomePins()).at(-1).id, inbound.id);
    assert.equal(render(inbound, true, true).message, app.load('i18n').messages.en.homeAddTransit.savedAndPinned);
    slots = [];
    await render(outward, true, true).save();
    assert.equal(render(outward, true, true).message, app.load('i18n').messages.en.homeAddTransit.full);
    assert.equal((await pins.readHomePins()).length, 4);
    await ferry.setFerryFavorite(inbound, false);
    assert.deepEqual(await pins.readHomePins(), beforePins);
    const tramStore = app.load('tram-favorites');
    const [tram] = app.load('tram-favorite-identity').tramFavoriteOptions(99139);
    intent = undefined; slots = [];
    await render(tram, false).save();
    assert.equal(tramStore.useTramFavorites().items.length, 0);
    await tramStore.setTramFavorite(tram, true);
    intent = 'add-home-transit'; slots = [];
    const tramShortcut = ui.HomeTransitPinAction({ action: render(tram, true), saved: true });
    elements(tramShortcut).find(({ type }) => type === 'Pressable').props.onPress();
    await pins.waitForTransportFavoriteWrites();
    assert.equal((await pins.readHomePins()).at(-1).id, tram.id);
    assert.equal(render(tram, true).message, app.load('i18n').messages.en.homeAddTransit.pinned);
    await tramStore.setTramFavorite(tram, false);
    assert.deepEqual(await pins.readHomePins(), beforePins);
    intent = undefined;
    app.close();
    const restarted = loadApp(file);
    assert.deepEqual(await restarted.load('home-transport-pins').readHomePins(), beforePins);
    assert.equal((await restarted.load('bus-favorites').readBusFavorites()).length, 3);
    restarted.close();
    console.log('PASS: scoped four-mode save/pin, normal isolation, fourth/fifth, duplicate/concurrent adds, rollback, feedback and restart');
  } finally { app.close(); }
}

async function testV13RailDirections() {
  const file = join(scratch, 'direction-v12-upgrade.db');
  const released = execFileSync('git', ['show', '2603934:src/database.ts'], { cwd: root, encoding: 'utf8' });
  const historical = [...released.matchAll(/transaction\.execAsync\(`([^\x60]+)`\)/g)].map((match) => match[1]);
  assert.equal(historical.length, 12);
  assert.deepEqual(sqlFromSource.slice(0, 12), historical, 'All historical migrations are immutable');
  const seed = new DatabaseSync(file);
  seed.exec(historical.join('\n'));
  seed.exec(`INSERT INTO railway_favorites VALUES
    ('mtr', 'ISL', 'ADM', '港島綫', 'Island Line', '金鐘', 'Admiralty', 1, 2),
    ('mtr', 'EAL', 'ADM', '東鐵綫', 'East Rail Line', '金鐘', 'Admiralty', 3, 4),
    ('light_rail', '610', '380', '610', '610', '洪水橋', 'Hung Shui Kiu', 5, 6),
    ('light_rail', '705', '430', '705', '705', '天水圍', 'Tin Shui Wai', 7, 8);
    INSERT INTO home_transport_pins (position, mode, line_id, station_id) VALUES
    (1, 'mtr', 'ISL', 'ADM'), (2, 'mtr', 'EAL', 'ADM'), (3, 'light_rail', '610', '380'), (4, 'light_rail', '705', '430');
    INSERT INTO user_settings VALUES (1, 'en');`);
  const contents = (db) => ['railway_favorites', 'home_transport_pins', 'user_settings'].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
  const before = contents(seed);
  seed.close();
  const broken = loadApp(file, { failAfterV13: true });
  await assert.rejects(broken.load('database').getDatabase(), /v13 DDL/);
  const unchanged = new DatabaseSync(file);
  assert.equal(version(unchanged), 12);
  assert.deepEqual(contents(unchanged), before, 'v13 DDL and data writes roll back as one transaction');
  unchanged.close();
  let failConversion = false;
  const app = loadApp(file, { beforeQuery(sql) {
    if (failConversion && sql.startsWith('DELETE FROM railway_favorites')) throw Error('Conversion failure');
  }, stubs: { react: { useEffect() {}, useSyncExternalStore: (_subscribe, get) => get() } } });
  try {
    const db = await app.load('database').getDatabase();
    const repo = app.load('railway-favorites');
    const pins = app.load('home-transport-pins');
    const hooks = app.load('railway-favorite-hooks');
    const legacy = await repo.listRailwayFavorites();
    assert.equal((await db.getFirstAsync('PRAGMA user_version')).user_version, 19);
    assert.equal(legacy.length, 4);
    assert.ok(legacy.every((favorite) => !favorite.directionId));
    assert.deepEqual((await db.getAllAsync('SELECT direction_id FROM railway_favorites')).map((row) => row.direction_id), Array(4).fill('legacy'));
    assert.deepEqual((await db.getAllAsync('SELECT position FROM home_transport_pins ORDER BY position')).map((row) => row.position), [1, 2, 3, 4]);
    const oldOrder = await pins.readHomePins();
    await assert.rejects(repo.setRailwayFavorite(oldOrder[0], true), /direction/);
    const up = { ...oldOrder[0], directionId: 'UP' };
    const down = { ...up, directionId: 'DOWN' };
    await hooks.loadRailwayFavorites();
    assert.equal(await hooks.convertSavedRailwayDirection(up), true);
    assert.deepEqual(await pins.readHomePins(), [up, ...oldOrder.slice(1)]);
    assert.equal(hooks.useRailwayFavorite(up).saved, true);
    assert.equal(hooks.useRailwayFavorite(oldOrder[0]).saved, false);
    assert.equal((await repo.setRailwayFavorite(down, true, true)).outcome, 'limit');
    assert.equal((await repo.listRailwayFavorites()).length, 5, 'Full Home still permits a separate opposite-direction save');
    assert.equal(await pins.changeHomePin({ type: 'unpin', pin: oldOrder[1] }), 'ok');
    assert.equal(await pins.changeHomePin({ type: 'pin', pin: down }), 'ok');
    await pins.changeHomePin({ type: 'move', pin: down, step: -1 });
    assert.equal((await pins.readHomePins()).length, 4);
    const lrDirection = { ...oldOrder[2], directionId: '2' };
    await repo.setRailwayFavorite(lrDirection, true);
    await pins.changeHomePin({ type: 'unpin', pin: oldOrder[3] });
    await pins.changeHomePin({ type: 'pin', pin: lrDirection });
    const bothPinned = await pins.readHomePins();
    const legacyIndex = bothPinned.findIndex((pin) => pins.homePinKey(pin) === pins.homePinKey(oldOrder[2]));
    const converted = await repo.convertLegacyRailwayFavorite(lrDirection);
    const expected = bothPinned.flatMap((pin, i) => i === legacyIndex ? [lrDirection]
      : pins.homePinKey(pin) === pins.homePinKey(lrDirection) ? [] : [pin]);
    assert.deepEqual(await pins.readHomePins(), expected, 'Duplicate merge keeps the legacy slot and all unrelated relative order');
    assert.equal(converted.filter((favorite) => favorite.mode === 'light_rail' && favorite.lineId === '610').length, 1);
    const lrOpposite = { ...lrDirection, directionId: '1' };
    await repo.setRailwayFavorite(lrOpposite, true);
    assert.equal((await repo.listRailwayFavorites()).filter((favorite) => favorite.mode === 'light_rail' && favorite.lineId === '610').length, 2);
    const pinnedBeforeCancel = await pins.readHomePins();
    await repo.setRailwayFavorite(lrOpposite, false);
    assert.deepEqual(await pins.readHomePins(), pinnedBeforeCancel, 'Cancelling one Light Rail direction preserves the other direction and pin');
    assert.ok((await repo.listRailwayFavorites()).some((favorite) => repo.railwayFavoriteId(favorite) === repo.railwayFavoriteId(lrDirection)));

    const beforePins = await pins.readHomePins();
    const beforeFavorites = await repo.listRailwayFavorites();
    const loop = { ...oldOrder[3], directionId: 'loop' };
    failConversion = true;
    await assert.rejects(repo.convertLegacyRailwayFavorite(loop), /Conversion/);
    failConversion = false;
    assert.deepEqual(await pins.readHomePins(), beforePins);
    assert.deepEqual(await repo.listRailwayFavorites(), beforeFavorites);
    await repo.convertLegacyRailwayFavorite(loop);
    for (const invalid of [{ ...up, directionId: '1' }, { ...loop, directionId: '2' }, { ...up, stationId: 'CHW' }]) {
      await assert.rejects(repo.setRailwayFavorite(invalid, true), /Unavailable/);
    }
    await Promise.all(Array.from({ length: 5 }, () => repo.setRailwayFavorite(up, true)));
    assert.equal((await repo.listRailwayFavorites()).filter((favorite) => repo.railwayFavoriteId(favorite) === repo.railwayFavoriteId(up)).length, 1);
    const endPins = await pins.readHomePins();
    await assert.rejects(db.runAsync("INSERT INTO home_transport_pins (position, mode, line_id, station_id, direction_id) VALUES (4, 'mtr', 'TML', 'TIS', 'UP')"), /Missing home pin target/);
    await assert.rejects(db.runAsync("UPDATE railway_favorites SET direction_id = 'legacy' WHERE mode = 'mtr' AND line_id = 'ISL' AND direction_id = 'UP'"), /pinned railway identity/);
    assert.equal((await db.getFirstAsync('PRAGMA integrity_check')).integrity_check, 'ok');
    app.close();
    const restarted = loadApp(file);
    try {
      assert.deepEqual(await restarted.load('home-transport-pins').readHomePins(), endPins);
      const reopened = restarted.load('railway-favorites');
      await reopened.setRailwayFavorite(up, false);
      assert.ok((await reopened.listRailwayFavorites()).some((favorite) => reopened.railwayFavoriteId(favorite) === reopened.railwayFavoriteId(down)));
      assert.ok(!(await restarted.load('home-transport-pins').readHomePins()).some((pin) => pins.homePinKey(pin) === pins.homePinKey(up)));
      assert.equal((await (await restarted.load('database').getDatabase()).getFirstAsync('PRAGMA user_version')).user_version, 19);
    } finally { restarted.close(); }
    console.log('PASS: exact v12→v13, atomic rollback, explicit directions, legacy compatibility/conversion/duplicate merge, pin slots/order, single-direction removal and restart');
  } finally { app.close(); }
}

async function testFerryPreferencesV14() {
  const file = join(scratch, 'ferry-v14.db');
  const prior = execFileSync('git', ['show', '5eb38d5:src/database.ts'], { cwd: root, encoding: 'utf8' });
  const historical = [...prior.matchAll(/transaction\.execAsync\(`([^\x60]+)`\)/g)].map((match) => match[1]);
  assert.equal(historical.length, 13);
  assert.deepEqual(sqlFromSource.slice(0, 13), historical);
  const seed = new DatabaseSync(file);
  seed.exec(historical.join('\n'));
  seed.exec(`
    INSERT INTO user_settings VALUES (1,'en');
    INSERT INTO bus_favorites (id,source,route_number,direction,stop_id,stop_seq,repeated_stop,
      station_zh,station_en,destination_zh,destination_en,created_at,updated_at)
    VALUES ('bus','citybus','1','outbound','000001',1,0,'站','Stop','終點','End',1,1);
    INSERT INTO railway_favorites VALUES
      ('mtr','ISL','ADM','legacy','港島綫','Island Line','金鐘','Admiralty',1,1),
      ('light_rail','610','380','2','610','610','洪水橋','Hung Shui Kiu',1,1);
    INSERT INTO gmb_favorites VALUES ('2009246:2:3:10',2009246,2,3,10,'KLN','2','站','Stop','總站','End',1);
    INSERT INTO home_transport_pins (position,mode,bus_id) VALUES (1,'bus','bus');
    INSERT INTO home_transport_pins (position,mode,line_id,station_id,direction_id)
      VALUES (2,'mtr','ISL','ADM','legacy'),(3,'light_rail','610','380','2');
    INSERT INTO home_transport_pins (position,mode,gmb_id) VALUES (4,'gmb','2009246:2:3:10');
  `);
  const oldTables = ['user_settings', 'bus_favorites', 'railway_favorites', 'gmb_favorites', 'home_transport_pins'];
  const oldData = (db) => oldTables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()
    .map(({ ferry_id, tram_id, mtr_reference_id = null, mtr_line_ref = null, ...row }) => {
      assert.equal(mtr_reference_id, null); assert.equal(mtr_line_ref, null); return row;
    }));
  const before = oldData(seed);
  seed.close();
  const broken = loadApp(file, { failAfterV14: true });
  await assert.rejects(broken.load('database').getDatabase(), /v14 DDL/);
  const rollback = new DatabaseSync(file);
  assert.equal(version(rollback), 13);
  assert.deepEqual(oldData(rollback), before);
  assert.equal(rollback.prepare("SELECT 1 FROM sqlite_schema WHERE name='ferry_favorites'").get(), undefined);
  rollback.close();

  const gate = { hkkfPreviewEnabled: true };
  const stubs = { '@/hkkf-preview': gate, react: { useEffect() {}, useSyncExternalStore: (_subscribe, get) => get() } };
  let failPin = false;
  const app = loadApp(file, { stubs, beforeQuery(sql) {
    if (failPin && sql.startsWith('INSERT INTO home_transport_pins')) throw Error('Injected pin failure');
  } });
  const db = await app.load('database').getDatabase();
  const upgraded = new DatabaseSync(file);
  assert.equal(version(upgraded), 19);
  assert.deepEqual(oldData(upgraded), before);
  upgraded.close();
  const pins = app.load('home-transport-pins');
  const store = app.load('ferry-favorites');
  const all = [1, 2, 3, 4].flatMap((route) => ['inbound','outbound'].map((bound) => store.ferryFavorite(route, bound)));
  assert.equal(new Set(all.map(pins.homePinKey)).size, 8);
  const [outward, back, fault, ...extra] = all;
  const previous = await pins.readHomePins();
  const keys = (items) => items.map(pins.homePinKey);
  assert.equal(await store.setFerryFavorite(outward, true, true), 'limit');
  assert.equal(await store.setFerryFavorite(back, true), 'ok');
  assert.deepEqual(await pins.readHomePins(), previous);
  await Promise.all(Array.from({ length: 4 }, () => store.setFerryFavorite(outward, true)));
  assert.equal(store.useFerryFavorites().items.length, 2);
  await pins.changeHomePin({ type: 'unpin', pin: previous[3] });
  failPin = true;
  assert.equal(await store.setFerryFavorite(fault, true, true), 'failed');
  failPin = false;
  assert.equal(store.useFerryFavorites().items.some(({ id }) => id === fault.id), false);
  assert.deepEqual(await pins.readHomePins(), previous.slice(0, 3));
  assert.equal(await store.setFerryFavorite(outward, true, true), 'ok');
  assert.equal(await pins.changeHomePin({ type: 'pin', pin: previous[3] }), 'limit');
  await pins.changeHomePin({ type: 'move', pin: outward, step: -1 });
  assert.deepEqual(keys(await pins.readHomePins()), keys([previous[0], previous[1], outward, previous[2]]));
  for (const favorite of [fault, ...extra]) assert.equal(await store.setFerryFavorite(favorite, true), 'ok');
  assert.equal(store.useFerryFavorites().items.length, 8);
  await assert.rejects(db.runAsync("INSERT INTO home_transport_pins (position, mode, ferry_id) VALUES (5, 'ferry', ?)", back.id), /CHECK/);

  gate.hkkfPreviewEnabled = false;
  assert.equal(store.useFerryFavorites().items.length, 0);
  assert.equal(await store.setFerryFavorite(outward, false), 'failed');
  assert.equal(await pins.changeHomePin({ type: 'unpin', pin: outward }), 'failed');
  assert.equal(await pins.changeHomePin({ type: 'pin', pin: previous[3] }), 'limit');
  await pins.changeHomePin({ type: 'move', pin: previous[2], step: -1 });
  const persisted = await pins.readHomePins();
  assert.deepEqual(keys(persisted), keys([previous[0], previous[2], outward, previous[1]]));
  assert.equal(persisted.filter(pins.isVisibleHomePin).length, 3);
  app.close();
  const restarted = loadApp(file, { stubs });
  try {
    assert.deepEqual(await restarted.load('home-transport-pins').readHomePins(), persisted);
    const reopened = restarted.load('ferry-favorites');
    await reopened.loadFerryFavorites();
    assert.deepEqual(reopened.useFerryFavorites().items, []);
    gate.hkkfPreviewEnabled = true;
    await reopened.loadFerryFavorites();
    assert.equal(reopened.useFerryFavorites().items.length, 8);
    assert.equal(await reopened.setFerryFavorite(outward, false), 'ok');
    assert.equal(reopened.useFerryFavorites().items.some(({ id }) => id === back.id), true);
    assert.equal((await restarted.load('home-transport-pins').readHomePins()).length, 3);
  } finally { restarted.close(); }
  const snapshot = json(join(root, 'assets/data/hkkf-preview.json'));
  const homeLinks = [];
  let locale = 'en';
  const scheduleApp = loadApp(':memory:', { stubs: {
    '@/hkkf-preview': gate,
    '@/language': { useLanguage: () => ({ locale, copy: scheduleApp.load('i18n').messages[locale] }) },
    'expo-router': { useRouter: () => ({ push: (href) => homeLinks.push(href) }) },
    'react-native': { View: 'View', Pressable: 'Pressable', StyleSheet: { create: (value) => value },
      useWindowDimensions: () => ({ width: 320, fontScale: 1.8 }) },
    '@/components/ui': { AppText: 'AppText', Icon: 'Icon' },
    '@/components/saved-bus-ui': { savedBusStyles: { card: {} } },
    '@/hkkf-timetable-hooks': { useHkkfTimetableRecord: () => ({ record: { table: snapshot.timetables['hkkf:route:3:outbound'], validatedAt: Date.parse('2026-11-30T00:00:00+08:00') } }) },
    '../assets/data/hkkf-preview.json': snapshot,
  } });
  const { homeFerrySchedule } = scheduleApp.load('home-ferry-schedule');
  const { HomeFavoriteFerry } = scheduleApp.load('components/home-favorite-ferry');
  const homeService = store.ferryFavorite(3, 'outbound');
  const at = (date) => Date.parse(date + '+08:00');
  assert.equal(homeFerrySchedule(homeService, at('2026-11-30T12:20:00')).next.time, '13:10');
  assert.equal(homeFerrySchedule(homeService, at('2026-11-30T13:11:00')).next.time, '13:45');
  assert.equal(homeFerrySchedule(homeService, at('2026-12-01T00:01:00')).next.time, '00:30');
  assert.equal(homeFerrySchedule(homeService, at('2026-11-30T23:59:00')).kind, 'ended');
  assert.equal(homeFerrySchedule(homeService, at('2026-12-07T00:00:00')).kind, 'expired');
  assert.equal(homeFerrySchedule({ ...homeService, id: 'missing' }, at('2026-11-30T12:20:00')).kind, 'missing');
  for (locale of ['en', 'zh-HK']) {
    const card = HomeFavoriteFerry({ favorite: homeService, now: at('2026-11-30T12:20:00') });
    const copy = scheduleApp.load('i18n').messages[locale].ferry;
    const text = elements(card).filter(({ type }) => type === 'AppText').map(({ props }) => props.children).flat().join(' ');
    for (const label of ['13:10', copy.homeScheduled, copy.departureIn(50), locale === 'en' ? 'West Berth' : '西泊位']) {
      assert.ok(text.includes(label), label);
    }
    assert.ok(!text.includes(copy.arrivals));
    elements(card).find(node => node.type === 'Pressable').props.onPress();
    assert.deepEqual(homeLinks.at(-1).params, { id: '3', operatorId: 'hkkf', direction: 'outbound' });
  }
  snapshot.capturedOn = '2026-12-23';
  const holidayApp = loadApp(':memory:', { stubs: { '../assets/data/hkkf-preview.json': snapshot } });
  const holidaySchedule = holidayApp.load('home-ferry-schedule').homeFerrySchedule;
  const holiday = holidaySchedule(homeService, at('2026-12-25T12:16:00'));
  assert.equal(holiday.next.time, '12:45');
  assert.equal(holiday.next.dayType, 'sundayOrPublicHoliday');
  console.log('PASS: exact v13 upgrade and rollback, eight ferry identities, saved-only at capacity, atomic pin failure, mixed reorder, disabled reservations and restart');
}

async function testTramPreferencesV15() {
  const file = join(scratch, 'tram-v15.db');
  const prior = execFileSync('git', ['show', 'bd67ead:src/database.ts'], { cwd: root, encoding: 'utf8' });
  const historical = [...prior.matchAll(/transaction\.execAsync\(`([^\x60]+)`\)/g)].map(match => match[1]);
  assert.equal(historical.length, 14);
  assert.deepEqual(sqlFromSource.slice(0, 14), historical);
  const seed = new DatabaseSync(file);
  seed.exec(historical.join('\n'));
  seed.exec(`
    INSERT INTO user_settings VALUES (1, 'en');
    INSERT INTO bus_favorites (id,source,route_number,direction,stop_id,stop_seq,repeated_stop,
      station_zh,station_en,destination_zh,destination_en,created_at,updated_at)
      VALUES ('bus','citybus','1','outbound','000001',1,0,'站','Stop','終點','End',1,1);
    INSERT INTO railway_favorites VALUES
      ('mtr','ISL','ADM','legacy','港島綫','Island Line','金鐘','Admiralty',1,1),
      ('light_rail','610','380','2','610','610','洪水橋','Hung Shui Kiu',1,1);
    INSERT INTO gmb_favorites VALUES ('2009246:2:3:10',2009246,2,3,10,'KLN','2','站','Stop','總站','End',1);
    INSERT INTO ferry_favorites (id,operator_id,route_id,direction_id,created_at)
      VALUES ('hkkf:route:3:outbound','hkkf',3,'outbound',1);
    INSERT INTO home_transport_pins (position,mode,bus_id) VALUES (1,'bus','bus');
    INSERT INTO home_transport_pins (position,mode,line_id,station_id,direction_id) VALUES (2,'mtr','ISL','ADM','legacy');
    INSERT INTO home_transport_pins (position,mode,ferry_id) VALUES (3,'ferry','hkkf:route:3:outbound');
  `);
  const legacy = db => ['user_settings', 'bus_favorites', 'railway_favorites', 'gmb_favorites', 'ferry_favorites', 'home_transport_pins']
    .map(table => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()
      .map(({ tram_id, mtr_reference_id = null, mtr_line_ref = null, ...row }) => {
        assert.equal(mtr_reference_id, null); assert.equal(mtr_line_ref, null); return row;
      }));
  const before = legacy(seed);
  seed.close();

  const broken = loadApp(file, { failAfterV15: true });
  await assert.rejects(broken.load('database').getDatabase(), /v15 DDL/);
  const restored = new DatabaseSync(file);
  assert.equal(version(restored), 14);
  assert.deepEqual(legacy(restored), before);
  assert.equal(restored.prepare("SELECT 1 FROM sqlite_schema WHERE name='tram_favorites'").get(), undefined);
  restored.close();

  const gate = { tramFeatureEnabled: true };
  const stubs = { '@/tram-feature': gate, '@/hkkf-preview': { hkkfPreviewEnabled: true },
    react: { useEffect() {}, useSyncExternalStore: (_subscribe, get) => get() } };
  let failPin = false;
  const app = loadApp(file, { stubs, beforeQuery(sql) {
    if (failPin && sql.startsWith('INSERT INTO home_transport_pins')) throw Error('Injected tram pin failure');
  } });
  const db = await app.load('database').getDatabase();
  const upgraded = new DatabaseSync(file);
  assert.equal(version(upgraded), 19);
  assert.deepEqual(legacy(upgraded), before);
  upgraded.close();
  const pins = app.load('home-transport-pins');
  const store = app.load('tram-favorites');
  const id = app.load('tram-favorite-identity');
  const tram = app.load('tram-static');
  const [west] = id.tramFavoriteOptions(99139);
  assert.equal(id.tramFavoriteTarget(west).locCode, '76W');
  const visits = tram.getTramBoardingVisitsForStop(west.stopId);
  assert.ok(new Set(visits.map(visit => visit.routeId)).size > 1);
  assert.deepEqual(new Set(visits.map(visit => id.tramFavoriteForVisit(visit).id)), new Set([west.id]));
  const [east] = id.tramFavoriteOptions(99240);
  assert.equal(id.tramFavoriteTarget(east).direction, 'eastbound');
  assert.notEqual(west.id, east.id);
  assert.equal(tram.getTramStop(99140).localizedStopNames['zh-HK'], tram.getTramStop(99212).localizedStopNames['zh-HK']);
  assert.notEqual(id.tramFavoriteOptions(99140)[0].id, id.tramFavoriteOptions(99212)[0].id);
  const candidates = [
    { key: 'west-verified', locCode: '76W', direction: 'westbound' },
    { key: 'east-verified', locCode: '76E', direction: 'eastbound' },
  ];
  const split = loadApp(':memory:', { stubs: { '@/tram-eta-mapping': {
    tramEtaTargets: () => candidates,
    tramEtaVisit: visit => visit.key === visits[0].key ? candidates[0] : candidates[1],
  } } }).load('tram-favorite-identity');
  const choices = split.tramFavoriteOptions(west.stopId);
  assert.equal(choices.length, 2);
  assert.notEqual(choices[0].id, choices[1].id);
  assert.deepEqual(choices.map(split.tramFavoriteTarget), candidates);
  assert.equal(split.tramFavoriteTarget(west), undefined, 'An older stop-only favorite cannot guess a new binding');
  assert.equal(split.tramFavoriteForVisit(visits[0]).id, choices[0].id);
  const [chaiWan] = id.tramFavoriteOptions(99101);
  assert.equal(id.tramFavoriteTarget(chaiWan).locCode, '02W');
  const chaiWanVisits = tram.getTramBoardingVisitsForStop(99101);
  assert.deepEqual(chaiWanVisits.map(visit => visit.routeId).sort(), [4001, 4002, 4007]);
  assert.equal(await store.setTramFavorite(chaiWan, true), 'ok');
  assert.ok(chaiWanVisits.every(visit => store.useTramFavorites().items.some(item => item.id === id.tramFavoriteForVisit(visit).id)));
  assert.equal(await store.setTramFavorite(id.tramFavoriteForVisit(chaiWanVisits[0]), false), 'ok');
  assert.deepEqual(store.useTramFavorites().items, []);
  const [happyValley] = id.tramFavoriteOptions(99304);
  assert.ok(happyValley);
  assert.equal(id.tramFavoriteTarget(happyValley), undefined);
  const [terminus] = id.tramFavoriteOptions(99313);
  assert.equal(id.tramFavoriteTarget(terminus).locCode, 'WST');
  const dropOff = tram.getTramVisitsForStop(99304).find(visit => visit.pickDrop === 1);
  assert.ok(dropOff);
  assert.equal(id.tramFavoriteForVisit(dropOff), undefined);
  assert.equal(await store.setTramFavorite(id.tramFavorite(99999), true, true), 'failed');

  failPin = true;
  assert.equal(await store.setTramFavorite(west, true, true), 'failed');
  assert.equal(await db.getFirstAsync('SELECT 1 FROM tram_favorites WHERE id = ?', west.id), null);
  assert.equal((await pins.readHomePins()).length, 3);
  failPin = false;
  assert.deepEqual(await Promise.all([
    store.setTramFavorite(west, true, true), store.setTramFavorite(west, true, true),
    store.setTramFavorite(east, true, true),
  ]), ['ok', 'ok', 'limit']);
  assert.equal((await db.getAllAsync('SELECT id FROM tram_favorites')).length, 2);
  assert.deepEqual((await pins.readHomePins()).map(pin => pin.mode), ['bus','mtr','ferry','tram']);
  await assert.rejects(db.runAsync("INSERT INTO home_transport_pins (position, mode, tram_id) VALUES (5, 'tram', ?)", east.id), /CHECK/);
  assert.equal(await store.setTramFavorite(happyValley, true), 'ok');
  assert.equal(await pins.changeHomePin({ type: 'unpin', pin: west }), 'ok');
  assert.ok(await db.getFirstAsync('SELECT 1 FROM tram_favorites WHERE id = ?', west.id));
  assert.equal(await pins.changeHomePin({ type: 'pin', pin: happyValley }), 'ok');
  assert.equal(await pins.changeHomePin({ type: 'move', pin: happyValley, step: -1 }), 'ok');
  app.close();

  const restarted = loadApp(file, { stubs });
  const restartedPins = restarted.load('home-transport-pins');
  const restartedStore = restarted.load('tram-favorites');
  await restartedStore.loadTramFavorites();
  assert.deepEqual(new Set(restartedStore.useTramFavorites().items.map(f => f.id)), new Set([west.id, east.id, happyValley.id]));
  assert.deepEqual((await restartedPins.readHomePins()).map(pin => pin.mode), ['bus','mtr','tram','ferry']);
  gate.tramFeatureEnabled = false;
  assert.deepEqual(restartedStore.useTramFavorites().items, []);
  assert.equal(restartedPins.isVisibleHomePin(happyValley), false);
  assert.equal(await restartedStore.setTramFavorite(happyValley, false), 'failed');
  assert.equal(await restartedPins.changeHomePin({ type: 'unpin', pin: happyValley }), 'failed');
  assert.equal(await restartedPins.changeHomePin({ type: 'pin', pin: { mode: 'gmb', id: '2009246:2:3:10' } }), 'limit');
  gate.tramFeatureEnabled = true;
  assert.equal(await restartedStore.setTramFavorite(happyValley, false), 'ok');
  assert.deepEqual((await restartedPins.readHomePins()).map(pin => pin.mode), ['bus','mtr','ferry']);
  assert.equal((await (await restarted.load('database').getDatabase()).getAllAsync('PRAGMA foreign_key_check')).length, 0);
  restarted.close();
  console.log('PASS: exact v14 upgrade, v15 rollback, tram identity, Web-free static fallback, concurrent shared pin limit, restart and hidden pin reservations');
}

async function testTramHomeCard() {
  let locale = 'en';
  const gate = { tramFeatureEnabled: true, tramEtaEnabled: true };
  const routes = [], readModes = [], registrations = [], pulls = [];
  let status = 'ready';
  let closed = false;
  const original = loadApp(':memory:').load('tram-static');
  const app = loadApp(':memory:', { stubs: {
    '@/language': { useLanguage: () => ({ locale, copy: app.load('i18n').messages[locale] }) },
    'expo-router': { useRouter: () => ({ push: href => routes.push(href) }) },
    'react-native': { View: 'View', Pressable: 'Pressable', StyleSheet: { create: value => value, hairlineWidth: 1 }, useWindowDimensions: () => ({ fontScale: 1 }) },
    '@/components/ui': { AppText: 'AppText', Icon: 'Icon', EmptyState: 'EmptyState' },
    '@/components/saved-bus-ui': { savedBusStyles: { card: {} } },
    '@/tram-feature': gate,
    '@/tram-static': { ...original, getTramStopServiceStatus: stopId => closed && stopId === 99313
      ? { serviceStatus: 'temporarily_closed' } : original.getTramStopServiceStatus(stopId) },
    '@/home-eta-refresh': { useHomeEtaRegistration: (register, refresh) => { registrations.push(register); register(refresh); } },
    '@/tram-eta-hooks': { useTramEta: (target, options) => {
      readModes.push({ target, options });
      const receivedAt = Date.parse('2026-12-02T23:59:00+08:00');
      const near = { status: 'live', destination: 'Kennedy Town', minutes: 4, arrivalAt: receivedAt + 4 * 60_000 };
      const departure = { status: 'scheduledDeparture', destination: 'North Point', scheduledDepartureAt: receivedAt + 120_000 };
      return { result: { status, receivedAt, entries: [near, near, departure, near] }, refresh: async () => { pulls.push(target.locCode); } };
    } },
  } });
  const { HomeFavoriteTram, HomeTramArrivals } = app.load('components/home-favorite-tram');
  const identity = app.load('tram-favorite-identity');
  const [terminus] = identity.tramFavoriteOptions(99313);
  const [staticOnly] = identity.tramFavoriteOptions(99304);
  const [chaiWan] = identity.tramFavoriteOptions(99101);
  let pullRefresh;
  const registerRefresh = (refresh) => { pullRefresh = refresh; };
  const printed = tree => elements(tree).filter(node => node.type === 'AppText').map(node => node.props.children).flat().join(' ');
  for (locale of ['en', 'zh-HK']) {
    const copy = app.load('i18n').messages[locale].tram;
    const card = HomeFavoriteTram({ favorite: terminus, registerRefresh });
    const cardNodes = elements(card);
    assert.ok(cardNodes.some(({ props }) => props.name === 'chevron.right'));
    assert.ok(!cardNodes.some(({ props }) => props.style?.borderTopWidth > 0), 'Compact Home has no separate forecast panel');
    assert.ok(printed(card).includes(`WST · ${copy.eastbound}`));
    const directionalName = HomeFavoriteTram({ favorite: chaiWan, registerRefresh });
    assert.ok(printed(directionalName).includes('02W'));
    assert.ok(!printed(directionalName).includes(`02W · ${copy.westbound}`));
    cardNodes.find(node => node.type === 'Pressable').props.onPress();
    assert.deepEqual(routes.at(-1), { pathname: '/tram/[kind]', params: { kind: 'stop', id: '99313' } });
    const registered = elements(card).find(node => node.type === HomeTramArrivals);
    assert.ok(registered);
    const rendered = HomeTramArrivals(registered.props);
    const predictions = elements(rendered).filter(node => node.props.accessible);
    assert.equal(predictions.length, 3);
    assert.ok(elements(predictions[0]).some(node => node.type === 'AppText' && node.props.variant === 'title'));
    assert.ok(elements(predictions[2]).some(node => node.type === 'AppText' && node.props.variant === 'detail'));
    assert.equal(new Set(predictions.map(node => node.key)).size, 3);
    assert.ok(printed(rendered).includes(copy.eta.minutes(4)));
    assert.ok(printed(rendered).includes(copy.eta.scheduled + ' 2026-12-03 00:01'));
    assert.equal(readModes.at(-1).options, undefined, 'Home uses the same default foreground lifecycle as details');
    assert.equal(readModes.at(-1).target.locCode, 'WST');
    assert.equal(registrations.at(-1), registerRefresh);
    await pullRefresh();
    assert.equal(pulls.at(-1), 'WST');
    status = 'stale';
    assert.ok(printed(HomeTramArrivals(registered.props)).includes(copy.eta.stale));
    status = 'noForecast';
    assert.ok(printed(HomeTramArrivals(registered.props)).includes(copy.eta.noForecast));
    status = 'ready';
    assert.ok(printed(HomeFavoriteTram({ favorite: staticOnly, registerRefresh })).includes(copy.eta.homeUnsupported));
    assert.equal(elements(HomeFavoriteTram({ favorite: staticOnly, registerRefresh })).some(node => node.type === HomeTramArrivals), false);
    gate.tramEtaEnabled = false;
    assert.equal(elements(HomeFavoriteTram({ favorite: terminus, registerRefresh })).some(node => node.type === HomeTramArrivals), false);
    gate.tramEtaEnabled = true;
  }
  closed = true;
  assert.equal(identity.tramFavoriteOptions(99313).length, 0);
  assert.equal(identity.tramFavoriteTarget(terminus), undefined);
  assert.ok(printed(HomeFavoriteTram({ favorite: terminus, registerRefresh })).includes(app.load('i18n').messages[locale].tram.status.temporarily_closed));
  assert.equal(elements(HomeFavoriteTram({ favorite: terminus, registerRefresh })).some(node => node.type === HomeTramArrivals), false);
  console.log('PASS: rendered Home tram cards, duplicate source rows, three forecasts, cross-date planned departure, disabled and closed fixtures');
}

const checks = process.argv.includes('--nearby-only')
  ? Promise.resolve().then(testNearbyFavoriteButtons).then(testSavedFacilityIntegration)
  : test().then(testNearbyFavoriteButtons).then(testSavedFacilityIntegration).then(testRouteStopQuickFavorite).then(testRailwayFavorites).then(testHomePinMigration).then(testMinibusV11Migration)
  .then(testHomeAddTransit)
  .then(testV13RailDirections)
  .then(testFerryPreferencesV14)
  .then(testTramPreferencesV15)
  .then(testTramHomeCard)
  .then(testV12FourPins)
  .then(testPublishedV8Upgrade);
checks.then(() => console.log(process.argv.includes('--nearby-only') ? 'PASS: nearby facility favorite buttons, saved-place navigation and reference distances'
  : 'PASS: registry, SQLite v11, facility favorites, nearby bilingual filters, bus and railway favorites and shared Home pins'))
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => rmSync(scratch, { recursive: true, force: true }));
