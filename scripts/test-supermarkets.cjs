const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { harness } = require('./helpers/mtr-bus-harness.cjs');
const { environment, text } = require('./helpers/nearby-location-harness.cjs');
const { sources } = require('./helpers/traffic-news-harness.cjs');

const origin = { latitude: 22.436, longitude: 113.9975 };
for (const locale of ['zh-HK', 'en']) test('Nearby supermarket category, search and map ' + locale, async t => {
  const h = environment(t, { locale });
  h.mount(); await h.settle(); h.fix(0, origin); await h.settle();
  const labels = h.labels().nearby;
  h.press(labels.categories.supermarkets); await h.settle();
  const items = h.map().items;
  assert.equal(items.length, 417);
  assert.equal(new Set(items.map(i => i.id)).size, items.length);
  assert.ok(items.every((item, i) => item.facility.category === 'supermarkets'
    && (!i || item.distance >= items[i-1].distance)));
  assert.ok(text(h.tree()).includes('OpenStreetMap'));
  const { searchNearbyPlaces } = h.load('nearby-place-search');
  const stores = searchNearbyPlaces(locale === 'en' ? 'PARKnSHOP' : '百佳', 'supermarkets', origin);
  assert.ok(stores.facilityCount > 15);
  assert.equal(stores.facilities[0].officialId, 'node/6356625990');
  assert.equal(searchNearbyPlaces('雅珊園', 'supermarkets').facilities[0].officialId, 'node/13357071999');
  const map = h.map();
  map.onSelect(items[0]); await h.settle();
  assert.equal(h.map().selectedId, items[0].id);
  h.press(labels.list); await h.settle();
  assert.deepEqual(h.nodes().find(n => n.type === 'FlatList').props.data, items);
  assert.equal(h.requests.length, 1);
});

test('Global supermarket result resolves a real map destination', async () => {
  const urls = [];
  const load = sources({'react-native': {ActionSheetIOS: {showActionSheetWithOptions: (_, done) => done(0)},
    Linking: {openURL: async url => urls.push(url)}}});
  const search = load('global-search');
  const entry = search.searchFacilities(search.prepareGlobalSearchQuery('雅珊園')).results
    .find(r => r.identity.source === 'osm-supermarkets');
  const {facility} = load('facility-identity').resolveStableFacilityIdentity(entry.identity);
  assert.equal(facility.officialId, 'node/13357071999');
  await load('facility-navigation').showFacilityDirections(facility, 'en', load('i18n').messages.en.nearby.navigation);
  assert.match(urls[0], /daddr=22\.4339712,113\.9966769/);
});

async function legacy(t, failAt) {
  const h = harness({version15:true,failAt}); t.after(h.close);
  const tx = {execAsync: async sql => h.db.exec(sql), getFirstAsync: async sql => h.db.prepare(sql).get() ?? null};
  h.db.exec('BEGIN');
  await h.load('database-mtr-bus-migration').migrateMtrBusSchema(tx);
  await h.load('database-restaurant-migration').migrateRestaurantFavorites(tx);
  await h.load('database-ferry-migration').migrateFerryFavorites(tx);
  h.db.exec('COMMIT');
  for (const category of ['restaurants','toilets','pets','parks']) {
    h.db.prepare('INSERT INTO facility_favorites VALUES(?,?,?,?,?,?,?)').run('legacy',category,null,'Old',category,10,22);
  }
  assert.equal(h.db.prepare('PRAGMA user_version').get().user_version,18);
  assert.throws(() => h.db.exec("INSERT INTO facility_favorites VALUES('osm','id',NULL,'Store','supermarkets',1,1)"), /CHECK/);
  return h;
}
const oldRows = db => db.prepare('SELECT * FROM facility_favorites ORDER BY stable_facility_id').all();
for (const failAt of ['DROP TABLE facility_favorites;', 'PRAGMA user_version=19;']) test('v18 rollback at '+failAt, async t => {
  const h=await legacy(t,failAt), before=oldRows(h.db);
  await assert.rejects(h.load('database').getDatabase(), /Injected/);
  const db=new DatabaseSync(h.file); t.after(()=>db.close());
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,18);
  assert.deepEqual(oldRows(db),before);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});
test('v19 preserves legacy favorites and persists a supermarket through restart', async t => {
  const h=await legacy(t), before=oldRows(h.db);
  await h.load('database').getDatabase();
  assert.deepEqual(oldRows(h.db), before);
  const store=h.load('facility-favorites');
  const added=await store.addFacilityFavorite(h.load('facilities').supermarketFacilities[0]);
  assert.equal(added.status,'available');
  const retry=harness({file:h.file}); t.after(retry.close);
  const reopened=retry.load('facility-favorites');
  const saved=(await reopened.listFacilityFavorites()).find(r=>r.categorySnapshot==='supermarkets');
  assert.equal(reopened.resolveFacilityFavorite(saved).facility.officialId,added.facility.officialId);
  await reopened.removeFacilityFavorite(added.identity);
  assert.deepEqual(oldRows(retry.db),before);
  assert.deepEqual(retry.db.prepare('PRAGMA foreign_key_check').all(),[]);
});
