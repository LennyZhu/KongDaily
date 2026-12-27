const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { readFileSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { sources } = require('./helpers/traffic-news-harness.cjs');
const { harness } = require('./helpers/mtr-bus-harness.cjs');
const { environment, text } = require('./helpers/nearby-location-harness.cjs');
const metadata = require('../assets/data/fehd-restaurants-manifest.json');
const asset = join(__dirname, '../assets/data/fehd-restaurants.db');
const clean = value => JSON.parse(JSON.stringify(value));
function restaurantApp(t) {
  const db = new DatabaseSync(asset, { readOnly: true }), calls = [], counts = { imports: 0, opens: 0 };
  const user = harness(); t.after(user.close); t.after(() => db.close());
  const adapter = {
    async execAsync(sql) { db.exec(sql); }, async closeAsync() {},
    async getFirstAsync(sql, ...args) { calls.push({ sql }); return db.prepare(sql).get(...args) ?? null; },
    getFirstSync(sql, ...args) { calls.push({ sql }); return db.prepare(sql).get(...args) ?? null; },
    async getAllAsync(sql, ...args) { const rows = db.prepare(sql).all(...args); calls.push({ sql, rows: rows.length, args }); return rows; },
  };
  const load = sources({
    'expo-sqlite': { async importDatabaseFromAssetAsync(name) { counts.imports++; assert(name.startsWith('fehd-restaurants-')); },
      async openDatabaseAsync(name) { counts.opens++; assert.notEqual(name, 'kongdaily.db'); return adapter; } },
    '../assets/data/fehd-restaurants.db': 1,
    '@/database': { getDatabase: () => user.load('database').getDatabase() },
  });
  return { load, db, calls, counts, user };
}
function tables(db) {
  return clean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
    .map(({ name }) => [name, db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all()]));
}
function seed(db) {
  for (let i=1;i<=4;i++) {
    db.prepare(`INSERT INTO bus_favorites(id,source,route_number,direction,service_type,stop_id,stop_seq,repeated_stop,
      station_zh,station_en,destination_zh,destination_en,created_at,updated_at) VALUES(?,'kmbLwb','A34','outbound',?,'STOP',?,0,'站','Stop','終點','End',?,?)`)
      .run('legacy:'+i, String(i), i, i, i+10);
    db.prepare("INSERT INTO home_transport_pins(position,mode,bus_id) VALUES(?,'bus',?)").run(i,'legacy:'+i);
  }
  for(const [i,category] of ['toilets','parks','pets'].entries()) db.prepare('INSERT INTO facility_favorites VALUES(?,?,?,?,?,?,?)')
    .run('old:'+category,'unchanged-'+i,i===1?null:'舊收藏',i===0?null:'Old saved place',category,100+i,200+i);
  db.exec(`INSERT INTO user_settings VALUES(1,'en'); INSERT INTO bus_search_history VALUES('search:1','K65',NULL,10);
    INSERT INTO weather_cache VALUES('kongdaily:alerts:weather:read:v1','zh-HK',1,2,'{"old":"read"}');`);
}
async function v16(t, failAt) {
  const dir=mkdtempSync(join(tmpdir(),'kongdaily-fb14-migrate-'));t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const file=join(dir,'user.sqlite'),h=harness({file,version15:true,failAt});t.after(h.close);
  h.db.exec('BEGIN IMMEDIATE');
  await h.load('database-mtr-bus-migration').migrateMtrBusSchema({execAsync:async sql=>h.db.exec(sql),getFirstAsync:async sql=>h.db.prepare(sql).get()??null});
  h.db.exec('COMMIT');seed(h.db);return h;
}

test('FB-14 actual v16 upgrades atomically through v17 to v19, preserving every old value, history and all four pins; restart is idempotent',async t=>{
  const h=await v16(t),before=tables(h.db);
  assert.equal(h.db.prepare('PRAGMA user_version').get().user_version,16);
  assert.throws(()=>h.db.exec("INSERT INTO facility_favorites VALUES('fehd-restaurants','1234567890','餐廳','Restaurant','restaurants',1,1)"),/CHECK/);
  await h.load('database').getDatabase();
  assert.equal(h.db.prepare('PRAGMA user_version').get().user_version,19);
  assert.deepEqual(tables(h.db),before);
  assert.deepEqual(h.db.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(h.db.prepare('PRAGMA foreign_keys').get().foreign_keys,1);
  h.db.exec("INSERT INTO facility_favorites VALUES('fehd-restaurants','1234567890','餐廳','Restaurant','restaurants',1,1)");
  assert.throws(()=>h.db.exec("INSERT INTO facility_favorites VALUES('other','123','未知',NULL,'unknown',1,1)"),/CHECK/);
  const complete=tables(h.db);h.close();const restarted=harness({file:h.file});t.after(restarted.close);
  await restarted.load('database').getDatabase();assert.deepEqual(tables(restarted.db),complete);
  assert.equal(restarted.db.prepare('SELECT count(*) n FROM home_transport_pins').get().n,4);
});

for(const failAt of ['FROM facility_favorites;','DROP TABLE facility_favorites;','PRAGMA user_version=17;']) test('FB-14 v16 rollback restores DDL and every row after failure at '+failAt,async t=>{
  const h=await v16(t,failAt),before=tables(h.db),schema=clean(h.db.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY name').all());
  await assert.rejects(h.load('database').getDatabase(),/Injected/);
  const raw=new DatabaseSync(h.file);t.after(()=>raw.close());
  assert.equal(raw.prepare('PRAGMA user_version').get().user_version,16);
  assert.deepEqual(tables(raw),before);assert.deepEqual(clean(raw.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY name').all()),schema);
  assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(),[]);
  const retry=harness({file:h.file});t.after(retry.close);await retry.load('database').getDatabase();assert.equal(retry.db.prepare('PRAGMA user_version').get().user_version,19);
});

test('FB-14 fresh v19 installation retains old source identities and enforces facility constraints',async t=>{
  const h=harness();t.after(h.close);await h.load('database').getDatabase();
  assert.equal(h.db.prepare('PRAGMA user_version').get().user_version,19);
  assert.equal(h.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.throws(()=>h.db.exec("INSERT INTO facility_favorites VALUES('','id','餐廳',NULL,'restaurants',1,1)"),/CHECK/);
  assert.throws(()=>h.db.exec("INSERT INTO home_transport_pins(position,mode,bus_id) VALUES(1,'bus','missing')"),/Missing/);
});

test('FB-14 snapshot verifies all identities, bilingual fields, scope, coordinates and integrity without any network',t=>{
  const h=restaurantApp(t);
  assert.equal(createHash('sha256').update(readFileSync(asset)).digest('hex'),metadata.sha256);
  assert.equal(h.db.prepare('SELECT count(*) n FROM restaurants').get().n,metadata.recordCount);
  assert.equal(h.db.prepare('SELECT count(DISTINCT licence) n FROM restaurants').get().n,metadata.recordCount);
  assert.equal(h.db.prepare('SELECT count(*) n FROM restaurant_geo').get().n,metadata.coordinateCount);
  const rows=h.db.prepare('SELECT licence,payload FROM restaurants').all();let missing=0;
  const sameNames=new Map();
  for(const row of rows){
    const r=JSON.parse(row.payload);assert.equal(r.officialId,row.licence);assert.match(row.licence,/^\d{10}$/);
    assert(['RL','RR','MR'].includes(r.officialType));assert(r.name.en&&r.name['zh-HK']&&r.address.en&&r.address['zh-HK']);
    assert(r.licenceExpiry>=metadata.snapshotDate);
    if(r.coordinate)assert(h.load('nearby-bus-data').isNearHongKong(r.coordinate));else missing++;
    sameNames.set(r.name.en,(sameNames.get(r.name.en)??0)+1);
  }
  assert.equal(missing,46);assert([...sameNames.values()].some(n=>n>10),'same-name branches remain separate licences');
  assert.equal(h.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.equal(h.counts.opens,0,'Module loading never opens or scans restaurant asset');
});

test('FB-14 bounded bilingual/Chinese-folded name and address search, exact identity, non-spatial detail and request reuse',async t=>{
  const h=restaurantApp(t),repo=h.load('restaurants');
  assert.equal(h.calls.length,0);
  const promise=repo.searchRestaurants('大家樂',15),same=repo.searchRestaurants('大家樂',15);assert.equal(promise,same);
  const result=await promise;assert(result.total>15);assert.equal(result.facilities.length,15);
  assert.equal((await repo.searchRestaurants('大家乐',15)).total,result.total);
  assert((await repo.searchRestaurants('cafe de coral',15)).total>0);
  assert((await repo.searchRestaurants('CHIU LUNG STREET',15)).total>0);
  assert.equal((await repo.searchRestaurants('zzzzzznonexistent')).total,0);
  assert.equal((await repo.searchRestaurants("' OR 1=1 --")).total,0);
  const missing=h.db.prepare('SELECT licence FROM restaurants WHERE latitude IS NULL LIMIT 1').get().licence;
  const facility=repo.findRestaurant(missing);assert.equal(facility.coordinate,undefined);
  assert((await repo.searchRestaurants(facility.name.en)).facilities.some(r=>r.officialId===missing));
  const identity=h.load('facility-identity').resolveStableFacilityIdentity({source:metadata.source,stableFacilityId:missing});assert.equal(identity.status,'available');
  assert.equal(h.counts.imports,1);assert.equal(h.counts.opens,1);
  const query=h.calls.find(c=>c.sql.includes('MATCH')&&c.sql.includes('LIMIT'));
  assert(query);assert(query.rows<=15);assert(h.db.prepare('EXPLAIN QUERY PLAN '+query.sql).all(...query.args).some(r=>r.detail.includes('VIRTUAL TABLE INDEX')));
});

test('FB-14-FIX1 viewport queries equal visible bounds, preserve counts and keep large views bounded',async t=>{
  const h=restaurantApp(t),repo=h.load('restaurants'),{distanceBetween}=h.load('nearby-bus-data');
  const all=h.db.prepare('SELECT licence,latitude,longitude FROM restaurants WHERE latitude IS NOT NULL').all();
  const bounds=h.load('facility-browse'),landmarks=h.load('nearby-bus-landmarks').nearbyBusLandmarks;
  const points=[landmarks.hungShuiKiu,landmarks.yuenLong,landmarks.tuenMun,landmarks.central,{latitude:22.3193,longitude:114.1694}];
  const times=[];
  for(const point of points)for(const span of [.003,.022,.8]){
    const region={...point,latitudeDelta:span,longitudeDelta:span};
    const start=performance.now(),actual=await repo.readRestaurantViewport(region,landmarks.hungShuiKiu);
    times.push({point,span,ms:performance.now()-start,count:actual.total,payloads:actual.items.length,clusters:actual.clusters.length});
    const expected=all.filter(f=>bounds.facilityInViewport(f,region));
    assert.equal(actual.total,expected.length);
    assert.equal(actual.items.length+actual.clusters.reduce((n,c)=>n+c.count,0),expected.length);
    assert(actual.items.length<=repo.restaurantViewportPointLimit);assert(actual.clusters.length<=64);
    assert([...actual.items.map(r=>r.facility.coordinate),...actual.clusters.map(r=>r.coordinate)].every(p=>bounds.facilityInViewport(p,region)));
    if(!actual.clusters.length)assert.deepEqual(actual.items.map(r=>r.facility.officialId).sort(),expected.map(r=>r.licence).sort());
    for(const item of actual.items)assert.equal(item.distance,distanceBetween(landmarks.hungShuiKiu,item.facility.coordinate));
  }
  const region={...landmarks.central,latitudeDelta:1,longitudeDelta:1};
  const selected=all.find(r=>bounds.facilityInViewport(r,region));
  const withSelection=await repo.readRestaurantViewport(region,landmarks.hungShuiKiu,selected.licence);
  assert.equal(withSelection.items[0].facility.officialId,selected.licence);
  assert.equal(withSelection.items.length+withSelection.clusters.reduce((n,c)=>n+c.count,0),withSelection.total);
  const before=h.calls.length;await repo.readRestaurantViewport(region,landmarks.hungShuiKiu,selected.licence);assert.equal(h.calls.length,before);
  const query=h.calls.find(c=>c.sql.includes('restaurant_geo')&&c.args);assert(query);
  assert(h.db.prepare('EXPLAIN QUERY PLAN '+query.sql).all(...query.args).some(r=>r.detail.includes('restaurant_coordinates')));
  assert(h.calls.every(c=>!c.rows||c.rows<=repo.restaurantViewportPointLimit));
  writeFileSync('/tmp/kongdaily-fb14/fix1-viewport-performance.json',JSON.stringify({runtime:'Node SQLite on development Mac, not iPhone',times,maximumBridgeRows:Math.max(...h.calls.map(c=>c.rows??0))},null,2));
});

test('FB-14-FIX1 unbounded restaurant list pages match original spherical distance ordering without a radius cut-off',async t=>{
  const h=restaurantApp(t),repo=h.load('restaurants'),{distanceBetween}=h.load('nearby-bus-data');
  const reference=h.load('nearby-bus-landmarks').nearbyBusLandmarks.hungShuiKiu;
  const expected=h.db.prepare('SELECT licence,latitude,longitude FROM restaurants WHERE latitude IS NOT NULL').all()
    .map(r=>({...r,distance:distanceBetween(reference,r)})).sort((a,b)=>a.distance-b.distance||a.licence.localeCompare(b.licence));
  const first=await repo.readRestaurantList(reference),second=await repo.readRestaurantList(reference,60);
  assert.equal(first.total,metadata.coordinateCount);assert(first.hasMore);assert.equal(first.items.length,60);
  assert.deepEqual([...first.items,...second.items].map(r=>r.facility.officialId),expected.slice(0,120).map(r=>r.licence));
  const far=await repo.readRestaurantList(reference,metadata.coordinateCount-60);
  assert.equal(far.hasMore,false);assert(far.items.every(r=>r.distance>3000));
  assert.deepEqual(far.items.map(r=>r.facility.officialId),expected.slice(-60).map(r=>r.licence));
  const before=h.calls.length;await repo.readRestaurantList(reference,metadata.coordinateCount-60);assert.equal(h.calls.length,before);
  assert(h.calls.every(c=>!c.rows||c.rows<=60),'Only one page of payloads crosses the SQLite bridge');
});

test('FB-14-FIX1 viewport debounce rejects stale success/error before the next query starts and stops when inactive',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const h=restaurantApp(t),{createFacilityViewportRequest}=h.load('facility-browse');
  const landmarks=h.load('nearby-bus-landmarks').nearbyBusLandmarks;
  const regions=['hungShuiKiu','yuenLong','tuenMun'].map(key=>({...landmarks[key],latitudeDelta:.022,longitudeDelta:.022}));
  const reads=[],states=[];
  const request=createFacilityViewportRequest({initialRegion:regions[0],publish:s=>states.push(s),read:(region,reference)=>new Promise((resolve,reject)=>reads.push({region,reference,resolve,reject}))});
  request.configure(true,landmarks.hungShuiKiu);t.mock.timers.tick(0);assert.equal(reads.length,1);
  request.move(regions[1]);reads[0].resolve('old success');await Promise.resolve();assert(!states.some(s=>s.data));
  t.mock.timers.tick(199);assert.equal(reads.length,1);
  request.move(regions[2]);t.mock.timers.tick(200);assert.equal(reads.length,2);
  assert.deepEqual(reads[1].region,regions[2]);assert.deepEqual(reads[1].reference,landmarks.hungShuiKiu);
  request.move(regions[1]);reads[1].reject(Error('stale failure'));await Promise.resolve();assert(!states.at(-1).failed);
  t.mock.timers.tick(200);reads[2].resolve('current');await Promise.resolve();assert.equal(states.at(-1).data,'current');
  request.move(regions[0]);request.configure(false,landmarks.hungShuiKiu);t.mock.timers.tick(500);assert.equal(reads.length,3);
  request.dispose();request.configure(true,landmarks.hungShuiKiu);t.mock.timers.tick(0);assert.equal(reads.length,4,'Strict Mode effect cleanup/restart is safe');request.dispose();
});

test('FB-14-FIX1 real MapView gestures update Hung Shui Kiu → Yuen Long → Tuen Mun, zoom, categories and ignore late regions',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const data=restaurantApp(t),repo=data.load('restaurants'),bounds=data.load('facility-browse');
  const landmarks=data.load('nearby-bus-landmarks').nearbyBusLandmarks;
  const region=name=>({...landmarks[name],latitudeDelta:.022,longitudeDelta:.022});
  let delayYuen=false,release;
  const repository={...repo,async readRestaurantViewport(view,reference,selected){
    const result=await repo.readRestaurantViewport(view,reference,selected);
    if(delayYuen&&view.latitude===landmarks.yuenLong.latitude)return new Promise(resolve=>{release=()=>resolve(result);});
    return result;
  }};
  const h=environment(t,{nativeMap:true,restaurantRepository:repository});h.mount();await h.settle();h.fix(0,landmarks.hungShuiKiu);await h.settle();
  const native=()=>h.nodes().find(n=>n.type==='MapView');
  native().props.ref.current={animateToRegion:next=>h.cameras.push(next)};
  native().props.onMapReady();await h.settle();native().props.onRegionChangeComplete(region('hungShuiKiu'));await h.settle();
  h.params({category:'restaurants'});await h.settle();t.mock.timers.tick(0);await h.settle();
  async function drag(view){
    native().props.onPanDrag();native().props.onRegionChange(view);native().props.onRegionChangeComplete(view);
    await h.settle();t.mock.timers.tick(201);await h.settle();
  }
  function verify(view,reference=landmarks.hungShuiKiu){
    const map=h.map(),count=map.items.length+(map.clusters??[]).reduce((n,c)=>n+c.count,0);
    const all=data.db.prepare('SELECT latitude,longitude FROM restaurant_geo').all().filter(p=>bounds.facilityInViewport(p,view));
    assert.equal(count,all.length);assert(count>0);
    assert([...map.items.map(i=>i.facility.coordinate),...(map.clusters??[]).map(c=>c.coordinate)].every(p=>bounds.facilityInViewport(p,view)));
    assert.deepEqual(map.devicePoint,landmarks.hungShuiKiu,'Camera movement never becomes GPS');
    assert(map.items.every(item=>item.distance===data.load('nearby-bus-data').distanceBetween(reference,item.facility.coordinate)));
    const drawn=h.nodes().filter(n=>n.type==='Marker'&&!['device-location','search-center'].includes(n.props.identifier));
    assert(drawn.length<=100);
    return drawn.map(n=>[n.props.identifier,n.props.coordinate]);
  }
  verify(region('hungShuiKiu'));await drag(region('yuenLong'));verify(region('yuenLong'));await drag(region('tuenMun'));verify(region('tuenMun'));
  const cameraCalls=h.cameras.length;
  for(const category of ['toilets','parks','pets','restaurants']){
    h.params({category});await h.settle();t.mock.timers.tick(0);await h.settle();
    assert.deepEqual(h.map().initialRegion,region('tuenMun'));assert.equal(h.cameras.length,cameraCalls,'Categories keep the camera');
    if(category==='restaurants')verify(region('tuenMun'));
    else{
      assert(h.map().items.every(i=>i.facility.category===category));
      const expected=data.load('facilities').visibleFacilityMarkers(h.map().items,region('tuenMun'),{width:360,height:420});
      const drawn=h.nodes().filter(n=>n.type==='Marker'&&!['device-location','search-center'].includes(n.props.identifier));
      assert.deepEqual(drawn.map(n=>n.props.identifier).sort(),expected.map(m=>m.kind==='cluster'?m.id:m.item.id).sort());
    }
  }
  delayYuen=true;await drag(region('yuenLong'));assert(release);await drag(region('tuenMun'));
  const current=verify(region('tuenMun'));release();await h.settle();assert.deepEqual(verify(region('tuenMun')),current,'Late Yuen Long data cannot replace Tuen Mun');delayYuen=false;
  const close={...region('tuenMun'),latitudeDelta:.003,longitudeDelta:.003};await drag(close);verify(close);
  const wide={latitude:22.36,longitude:114.1,latitudeDelta:1,longitudeDelta:1};await drag(wide);verify(wide);
  assert(h.map().clusters.length<=64);assert.equal(h.map().items.length,0,'Full-HK map uses aggregate rows rather than all restaurant payloads');
  const cluster=h.nodes().find(n=>n.type==='Marker'&&n.props.identifier?.startsWith('restaurant-cell:'));
  cluster.props.onPress();await h.settle();t.mock.timers.tick(0);await h.settle();assert.equal(h.cameras.at(-1).latitudeDelta,.5,'Cluster tap retains native zoom behavior');
  assert.equal(h.requests.length,1,'Dragging, zooming and switching categories never acquire another GPS fix');
  assert(data.calls.every(c=>!c.rows||c.rows<=repo.restaurantViewportPointLimit));
  const browsed=h.map().initialRegion;
  h.params({view:'list'});await h.settle();
  let list=h.nodes().find(n=>n.type==='FlatList');assert.equal(list.props.data.length,60);
  const firstPage=await repo.readRestaurantList(landmarks.hungShuiKiu);
  assert.deepEqual(list.props.data.map(i=>i.id),firstPage.items.map(i=>i.id),'List distances still use the reference, not the dragged map centre');
  list.props.onEndReached();await h.settle();list=h.nodes().find(n=>n.type==='FlatList');assert.equal(list.props.data.length,120);
  list.props.onScroll({nativeEvent:{contentOffset:{y:420}}});
  h.focus(false);h.focus(true);await h.settle();
  assert.equal(h.nodes().find(n=>n.type==='FlatList').props.data.length,120);
  assert.equal(h.nodes().find(n=>n.type==='FlatList').props.contentOffset,list.props.contentOffset);
  h.params({view:'map'});await h.settle();t.mock.timers.tick(0);await h.settle();assert.deepEqual(h.map().initialRegion,browsed);
  const entry=h.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityHint===h.labels().nearby.searchPlaces);entry.props.onPress();await h.settle();
  h.nodes().find(n=>n.type==='NearbySearchSheet').props.onChoose({kind:'landmark',landmark:'yuenLong'});await h.settle();t.mock.timers.tick(0);await h.settle();
  assert.deepEqual(h.map().placePin.point,landmarks.yuenLong);verify(region('yuenLong'),landmarks.yuenLong);
  h.map().onLocate();await h.settle();assert.equal(h.requests.length,2);h.fix(1,landmarks.hungShuiKiu);await h.settle();t.mock.timers.tick(0);await h.settle();
  assert.deepEqual(h.map().devicePoint,landmarks.hungShuiKiu);assert.deepEqual(h.map().initialRegion,region('hungShuiKiu'));
});

test('FB-14-FIX2 restaurant map settles after initial load and native viewport echoes without resizing or dropping markers', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const data = restaurantApp(t);
  const repo = data.load('restaurants');
  const point = data.load('nearby-bus-landmarks').nearbyBusLandmarks.central;
  const region = { ...point, latitudeDelta: .022, longitudeDelta: .022 };
  let open, finish, hold = false, reads = 0;
  const initialGate = new Promise(resolve => { open = resolve; });
  const h = environment(t, { nativeMap: true, restaurantRepository: {
    ...repo,
    async ensureRestaurants() { await initialGate; return repo.ensureRestaurants(); },
    async readRestaurantViewport(...args) {
      reads++;
      const result = await repo.readRestaurantViewport(...args);
      return hold ? new Promise(resolve => { finish = () => resolve(result); }) : result;
    },
  } });
  h.mount(); await h.settle(); h.fix(0, point); await h.settle();
  const native = () => h.nodes().find(node => node.type === 'MapView');
  const nativeRef = native().props.ref;
  nativeRef.current = { animateToRegion: next => h.cameras.push(next) };
  native().props.onMapReady(); await h.settle();
  native().props.onRegionChangeComplete(region); await h.settle();
  const cameraCount = h.cameras.length;
  const label = h.labels().nearby.restaurantLoading;
  const nodes = require('./helpers/nearby-location-harness.cjs').nodes;
  const noticePath = (node, ancestors = []) => {
    if (Array.isArray(node)) return node.map(child => noticePath(child, ancestors)).find(Boolean);
    if (!node?.props) return undefined;
    const path = [...ancestors, node];
    return node.type === 'AppText' && text(node) === label ? path : noticePath(node.props.children, path);
  };
  const flow = () => {
    const body = h.nodes().find(node => Array.isArray(node.props.children)
      && node.props.children.some(child => child?.type === 'FacilitiesMap'));
    return body.props.children.filter(child => child?.props).map(child => child.type);
  };
  const originalFlow = flow();
  h.params({ category: 'restaurants' }); await h.settle();
  assert.equal(reads, 0, 'Viewport waits for catalogue initialization');
  assert.deepEqual(flow(), originalFlow, 'Loading inserts no in-flow sibling beside the map');
  const path = noticePath(h.tree());
  assert(path?.some(node => node.type === 'FacilitiesMap'), 'Initial notice is inside the map');
  assert(path?.some(node => node.props.style?.position === 'absolute'), 'Initial notice is out of layout flow');
  open(); await h.settle(); t.mock.timers.tick(0); await h.settle();
  assert.equal(reads, 1);
  assert(h.map().clusters.length > 0);
  assert.equal(noticePath(h.tree()), undefined);
  assert.deepEqual(flow(), originalFlow);
  const sqlCount = data.calls.length;
  for (let i = 0; i < 12; i++) {
    native().props.onPanDrag();
    const jitter = { ...region, latitude: region.latitude + (-1) ** i * .000002, latitudeDelta: region.latitudeDelta + .000004 };
    native().props.onRegionChange(jitter);
    native().props.onRegionChangeComplete({ ...jitter });
    await h.settle(); t.mock.timers.tick(250); await h.settle();
  }
  assert.equal(reads, 1); assert.equal(data.calls.length, sqlCount);
  const previousClusters = h.map().clusters;
  hold = true;
  native().props.onPanDrag();
  const changed = { ...region, latitudeDelta: .021, longitudeDelta: .021 };
  native().props.onRegionChange(changed); native().props.onRegionChangeComplete(changed);
  t.mock.timers.tick(200); await h.settle();
  assert.equal(reads, 2); assert(finish);
  assert.equal(h.map().clusters, previousClusters);
  assert(nodes(native()).some(node => node.type === 'Marker' && node.props.identifier?.startsWith('restaurant-cell:')));
  assert.equal(noticePath(h.tree()), undefined, 'Background refresh does not show catalogue loading');
  assert.deepEqual(flow(), originalFlow);
  finish(); await h.settle();
  assert.notEqual(h.map().clusters, previousClusters);
  assert.equal(native().props.ref, nativeRef);
  assert.equal(h.cameras.length, cameraCount);
  assert.equal(h.requests.length, 1);
});

test('FB-14-FIX3 selection survives the card/viewport feedback cycle, reselection, zoom and real favorite writes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = restaurantApp(t), repo = app.load('restaurants');
  const point = app.load('nearby-bus-landmarks').nearbyBusLandmarks.yuenLong;
  const full = { ...point, latitudeDelta: .015, longitudeDelta: .015 };
  let reads = 0;
  const h = environment(t, { nativeMap: true, getDatabase: () => app.user.load('database').getDatabase(),
    restaurantRepository: { ...repo, async readRestaurantViewport(...args) {
      reads++;
      return structuredClone(await repo.readRestaurantViewport(...args));
    } } });
  h.mount(); await h.settle(); h.fix(0, point); await h.settle();
  const native = () => h.nodes().find(node => node.type === 'MapView');
  const card = () => h.nodes().find(node => node.type === 'FacilitySelectionCard');
  const mapRef = native().props.ref;
  mapRef.current = { animateToRegion: next => h.cameras.push(next) };
  native().props.onMapReady(); await h.settle();
  const cameraCalls = h.cameras.length;
  async function viewport(region, height = 420) {
    h.nodes().find(node => node.props.onLayout).props.onLayout({ nativeEvent: { layout: { width: 360, height } } });
    native().props.onPanDrag();
    native().props.onRegionChange(region);
    native().props.onRegionChangeComplete({ ...region });
    await h.settle(); t.mock.timers.tick(225); await h.settle();
  }
  await viewport(full);
  h.params({ category: 'restaurants' }); await h.settle(); t.mock.timers.tick(0); await h.settle();
  const pins = () => h.nodes().filter(node => node.type === 'Marker' && node.props.identifier?.startsWith('["fehd-restaurants"'));
  assert(pins().length >= 2);
  const [edgePin, otherPin] = [...pins()].sort((a,b) =>
    Math.abs(b.props.coordinate.latitude - point.latitude) - Math.abs(a.props.coordinate.latitude - point.latitude));
  const selectedId = edgePin.props.identifier;
  const smaller = { ...full, latitudeDelta: Math.abs(edgePin.props.coordinate.latitude - point.latitude) * 1.5 };
  const beforeSelection = reads;
  edgePin.props.onPress(); await h.settle();
  assert.equal(card()?.props.selected.id, selectedId);
  for (let i = 0; i < 8; i++) {
    // Feed back the viewport the native map would report as the card takes or releases height.
    const open = !!card();
    await viewport(open ? { ...smaller, latitude: smaller.latitude + i * .00000001 } : full, open ? 290 : 420);
    assert.equal(card()?.props.selected.id, selectedId, 'Query completion must not remove the card at the new viewport edge');
  }
  assert(!h.map().items.some(item => item.id === selectedId), 'The smaller query actually excludes the selection');
  assert(reads > beforeSelection && reads <= beforeSelection + 2, 'Only selection and the initial resize may query');
  const settled = reads, sql = app.calls.length;
  await viewport(smaller, 290); await viewport(smaller, 290);
  assert.equal(reads, settled); assert.equal(app.calls.length, sql);
  const labels = h.labels().nearby;
  const beforeDisclosure = reads;
  for (let i = 0; i < 3; i++) {
    h.press(labels.restaurantSourceInformation); await h.settle();
    assert(text(card()).includes(labels.restaurantNotice));
    const expandedViewport = { ...smaller, latitudeDelta: smaller.latitudeDelta * .92 };
    await viewport(expandedViewport, 265);
    const expandedReads = reads;
    await viewport(expandedViewport, 265);
    assert.equal(reads, expandedReads);
    assert.equal(card()?.props.selected.id, selectedId);
    h.press(labels.restaurantSourceInformation); await h.settle();
    assert(!text(card()).includes(labels.restaurantNotice));
    await viewport(smaller, 290);
    assert.equal(card()?.props.selected.id, selectedId);
  }
  assert(reads <= beforeDisclosure + 6, 'Each meaningful map resize may query once');
  const afterDisclosure = reads;
  h.press(labels.facilityFavorites.add); await h.settle(); await viewport(smaller, 290);
  assert.equal(app.user.db.prepare('SELECT count(*) n FROM facility_favorites').get().n, 1);
  h.press(labels.facilityFavorites.remove); await h.settle(); await viewport(smaller, 290);
  assert.equal(app.user.db.prepare('SELECT count(*) n FROM facility_favorites').get().n, 0);
  assert.equal(reads, afterDisclosure); assert.equal(card()?.props.selected.id, selectedId);
  h.press(labels.closeFacility); await h.settle(); assert.equal(card(), undefined);
  await viewport(full); pins().find(pin => pin.props.identifier === selectedId).props.onPress(); await h.settle();
  assert.equal(card()?.props.selected.id, selectedId);
  pins().find(pin => pin.props.identifier === otherPin.props.identifier).props.onPress(); await h.settle();
  assert.equal(card()?.props.selected.id, otherPin.props.identifier);
  await viewport({ ...full, longitude: point.longitude + .01, longitudeDelta: .009 }, 290);
  assert.equal(card()?.props.selected.id, otherPin.props.identifier);
  h.press(labels.closeFacility); await h.settle();
  for (const category of ['toilets', 'pets', 'parks']) {
    h.params({ category }); await h.settle();
    const item = h.map().items[0];
    await viewport({ ...item.facility.coordinate, latitudeDelta: .00035, longitudeDelta: .00035 });
    const marker = h.nodes().find(node => node.type === 'Marker' && node.props.identifier === item.id);
    assert(marker, category); marker.props.onPress(); await h.settle();
    assert.equal(card()?.props.selected.id, item.id);
    await viewport({ ...item.facility.coordinate, latitudeDelta: .00025, longitudeDelta: .00035 }, 330);
    assert.equal(card()?.props.selected.id, item.id);
    h.press(labels.closeFacility); await h.settle(); assert.equal(card(), undefined);
  }
  assert.equal(native().props.ref, mapRef);
  assert.equal(h.cameras.length, cameraCalls);
  assert.equal(h.requests.length, 1);
});

test('FB-14 global search combines bounded restaurant hits with existing facilities before slicing and navigates by exact licence',async t=>{
  const h=restaurantApp(t),repo=h.load('restaurants'),global=h.load('global-search');
  const data=await repo.searchRestaurants('大家樂',30);
  const result=global.searchGlobal('大家樂',{category:'facility',restaurants:{data,loading:false}}).groups[0];
  assert.equal(result.totalMatches,data.total);assert.equal(result.results.length,15);assert.equal(result.hasMore,true);
  const entry=result.results[0];assert.equal(entry.identity.source,metadata.source);
  const destination=h.load('global-search-navigation').searchResultDestination(entry);
  assert.equal(destination.href.params.stableFacilityId,entry.identity.stableFacilityId);
  assert.equal(destination.href.params.source,metadata.source);
  const ordinary=global.searchGlobal('公廁',{category:'facility',restaurants:{data:{facilities:[],total:0},loading:false}}).groups[0];
  assert(ordinary.totalMatches>0);assert(ordinary.results.every(r=>r.facility.category==='toilets'));
  const region={latitude:22.3193,longitude:114.1694,latitudeDelta:.06,longitudeDelta:.06};
  const nearby=await repo.readRestaurantViewport(region,region);
  const markers=[...h.load('facilities').visibleFacilityMarkers(nearby.items,region,{width:320,height:500}),...nearby.clusters];
  assert(markers.length<=100);assert(markers.reduce((n,m)=>n+m.count,0)>markers.length);
});

test('FB-14 system map navigation uses the exact verified restaurant coordinate and refuses non-spatial listings',async t=>{
  const h=restaurantApp(t),repo=h.load('restaurants');await repo.ensureRestaurants();
  const facility=(await repo.searchRestaurants('大家樂',1)).facilities[0],urls=[],alerts=[];
  const nav=sources({'react-native':{ActionSheetIOS:{showActionSheetWithOptions:(_options,done)=>done(0)},
    Linking:{openURL:async url=>urls.push(url)},Alert:{alert:message=>alerts.push(message)}}})('facility-navigation');
  const labels=h.load('i18n').messages.en.nearby.navigation;
  await nav.showFacilityDirections(facility,'en',labels);
  assert(urls[0].includes(`daddr=${facility.coordinate.latitude},${facility.coordinate.longitude}`));
  await nav.showFacilityDirections({...facility,coordinate:undefined},'en',labels);
  assert.equal(urls.length,1);assert.deepEqual(alerts,[labels.invalidDestination]);
});

test('FB-14 real restaurant save/restart/remove keeps stable licence identity and legacy favorites unchanged',async t=>{
  const h=restaurantApp(t),repo=h.load('restaurants'),f=h.load('facility-favorites');await repo.ensureRestaurants();
  await h.user.load('database').getDatabase();seed(h.user.db);
  const facility=(await repo.searchRestaurants('大家樂',2)).facilities[0],before=tables(h.user.db);
  const resolved=await f.addFacilityFavorite(facility);assert.equal(resolved.status,'available');
  assert((await f.listFacilityFavorites()).some(r=>r.stableFacilityId===facility.officialId));
  await f.addFacilityFavorite(facility);assert.equal((await f.listFacilityFavorites()).length,4);
  const saved=(await f.listFacilityFavorites()).find(r=>r.source===metadata.source);
  assert.equal(f.resolveFacilityFavorite(saved).facility.officialId,facility.officialId);
  await f.removeFacilityFavorite(resolved.identity);assert.equal((await f.listFacilityFavorites()).length,3);
  assert.deepEqual(tables(h.user.db),before);
});

for(const locale of ['zh-HK','en']) test(`FB-14-FIX1 categories, shortcuts, detail return and independent re-entry preserve the viewport (${locale})`,async t=>{
  const h=environment(t,{locale});h.mount();await h.settle();h.fix(0);await h.settle();
  const labels=h.labels().nearby, tab=key=>h.nodes().find(n=>n.type==='Pressable'&&n.props.accessibilityRole==='tab'&&text(n)===labels.categories[key]);
  assert.deepEqual(h.nodes().filter(n=>n.type==='Pressable'&&n.props.accessibilityRole==='tab'&&Object.values(labels.categories).includes(text(n))).map(text),
    ['toilets','pets','parks','restaurants','supermarkets'].map(key=>labels.categories[key]));
  assert.equal(tab('toilets').props.accessibilityState.selected,true);
  assert.equal(h.nodes().some(n=>n.type==='Pressable'&&text(n)===labels.categories.all),false);
  assert(h.map().items.every(r=>r.facility.category==='toilets'));
  assert(h.map().items.some(r=>r.distance>2000));
  assert(!h.nodes().some(n=>n.props.accessibilityLabel===labels.facilityRadius),'No radius picker remains in either mode');
  tab('parks').props.onPress();await h.settle();
  assert(h.map().items.every(r=>r.facility.category==='parks'));
  const point=h.map().initialRegion,queries=h.requests.length;
  h.press(labels.list);await h.settle();
  const list=h.nodes().find(n=>n.type==='FlatList');list.props.onScroll({nativeEvent:{contentOffset:{y:320}}});
  h.focus(false);h.focus(true);await h.settle();
  assert.equal(tab('parks').props.accessibilityState.selected,true);
  assert.equal(h.nodes().find(n=>n.type==='FlatList').props.contentOffset,list.props.contentOffset,'Detail return does not reset the live list offset');
  h.press(labels.map);await h.settle();
  assert.deepEqual(h.map().initialRegion,point);
  assert.equal(h.requests.length,queries,'Returning from details reuses a fresh authorized point');
  h.leaveTab();h.enterTab();await h.settle();assert.equal(tab('toilets').props.accessibilityState.selected,true);
  h.leaveTab();h.enterTab({category:'pets'});await h.settle();assert.equal(tab('pets').props.accessibilityState.selected,true);
  h.press(labels.categories.restaurants);await h.settle();assert.deepEqual(h.map().items,[],'Other categories never masquerade as restaurant results');
  assert.equal(h.requests.length,queries,'Category/viewport changes do not request GPS');
});

test('FB-14 restaurant text lookup stays offline; only an explicit place lookup enables the existing LandsD request',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const requests=[];t.mock.method(globalThis,'fetch',async url=>{requests.push(String(url));return new Response('[]',{status:200});});
  const h=environment(t);h.mount(h.load('components/nearby-search-sheet').NearbySearchSheet,
    {category:'restaurants',onChoose(){},onClose(){},onEdit(){},onLocate(){},locating:false});
  h.nodes().find(n=>n.type==='TextInput').props.onChangeText('中環');await h.settle();
  t.mock.timers.tick(1000);await h.settle();assert.equal(requests.length,0);assert.equal(h.requests.length,0);
  h.press(h.labels().nearby.placeSearch.searchOnlinePlaces);t.mock.timers.tick(1000);await h.settle();
  assert.equal(requests.length,1);assert.equal(h.requests.length,0);
});

test('Hung Fuk shop 1 uses the reviewed point for viewport, distance, saved identity, search and navigation',async t=>{
  const h=restaurantApp(t),repo=h.load('restaurants'),licence='2294805589';
  const point={latitude:22.436036,longitude:113.997484};
  const previous={latitude:22.434968,longitude:113.995565};
  const view=center=>repo.readRestaurantViewport({...center,latitudeDelta:0.0008,longitudeDelta:0.0008},point);
  const found=(await repo.searchRestaurants('洪福商場')).facilities;
  const restaurant=found.find(f=>f.officialId===licence);
  assert.deepEqual(restaurant.coordinate,point);
  assert.match(restaurant.sourceName.en,/EPD/);
  assert.match(restaurant.sourceName['zh-HK'],/環保署/);
  assert(found.some(f=>f.officialId!==licence && !f.sourceName.en.includes('EPD')));
  assert.deepEqual((await repo.readRestaurantList(point)).items[0].facility.coordinate,point);
  assert.equal((await view(point)).items.find(r=>r.facility.officialId===licence).distance,0);
  assert(!(await view(previous)).items.some(r=>r.facility.officialId===licence));
  const saved=h.load('facility-identity').resolveStableFacilityIdentity({source:metadata.source,stableFacilityId:licence});
  assert.deepEqual(saved.facility.coordinate,point);
  const urls=[];
  const nav=sources({'react-native':{ActionSheetIOS:{showActionSheetWithOptions:(_,done)=>done(urls.length)},
    Linking:{openURL:async url=>urls.push(decodeURIComponent(url))},Alert:{alert:assert.fail}}})('facility-navigation');
  for(const locale of ['zh-HK','en'])await nav.showFacilityDirections(saved.facility,locale,h.load('i18n').messages[locale].nearby.navigation);
  assert.equal(urls.length,2);
  for(const url of urls)assert(url.includes('22.436036,113.997484'));
});

test('reviewed ALS premises keep each licence visible at its indexed point',async t=>{
  const repo=restaurantApp(t).load('restaurants');
  await repo.ensureRestaurants();
  const reviewed=Object.entries(metadata.coordinateReviews).filter(([,r])=>r.geoAddress);
  const additional=require('./restaurant-point-reviews.json');
  assert.equal(reviewed.length,22+additional.length);
  for(const entry of additional){
    const facility=repo.findRestaurant(entry.licence);
    assert.equal(facility.address['zh-HK'],entry.address);
    assert.equal(facility.coordinateReview.geoAddress,entry.geoAddress);
    assert.deepEqual(facility.coordinate,{latitude:entry.point[0],longitude:entry.point[1]});
  }
  // Same mall name, distinct phases. Never assign phase I to the phase II cluster.
  assert.deepEqual(repo.findRestaurant('2262800819').coordinate,{latitude:22.31879,longitude:114.15761});
  assert.deepEqual(repo.findRestaurant('3162806620').coordinate,{latitude:22.31646,longitude:114.16276});
  for(const [licence,review] of reviewed){
    const facility=repo.findRestaurant(licence),point=facility.coordinate;
    assert.equal(facility.coordinateReview.geoAddress,review.geoAddress);
    assert.match(facility.sourceName.en,/building/);
    assert.match(facility.sourceName['zh-HK'],/樓宇/);
    const view=await repo.readRestaurantViewport({...point,latitudeDelta:0.0008,longitudeDelta:0.0008},point);
    assert.equal(view.items.find(r=>r.facility.officialId===licence)?.distance,0);
  }
});
