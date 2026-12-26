const assert=require('node:assert/strict');
const {test}=require('node:test');
const {mkdtempSync,rmSync}=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {DatabaseSync}=require('node:sqlite');
const {harness}=require('./helpers/mtr-bus-harness.cjs');
const data=require('../assets/data/mtr-bus-static.json');
const real=require('./fixtures/mtr-bus-eta.json').responses;
const now=Date.parse('2026-12-07T22:42:55+08:00');
const target=(number='K65',bound='outbound',seq=1)=>{
  const pattern=data.patterns.find(p=>p.number===number&&p.referenceId===number&&p.direction===bound);
  const stop=pattern.stops.find(s=>s.seq===seq);
  return {source:'mtrBus',number,direction:bound,referenceId:pattern.referenceId,lineRef:pattern.lineRef,stopId:stop.id,stopSeq:stop.seq};
};
const clean=v=>JSON.parse(JSON.stringify(v));
function snapshot(db) {
  return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>
    [name,clean(db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all())]));
}
function seed(db) {
  for(let i=1;i<=4;i++) {
    db.prepare('INSERT INTO bus_favorites(id,source,route_number,direction,service_type,nlb_route_id,stop_id,stop_seq,repeated_stop,station_zh,station_en,destination_zh,destination_en,destination_stop_id,created_at,updated_at,pin_order) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run('old:'+i,i===2?'citybus':i===3?'nlb':'kmbLwb',i===3?'B2':'A34',i===3?null:'outbound',i===2||i===3?null:String(i),i===3?'37':null,'OLD-STOP-'+i,i,0,'原站'+i,'Old stop '+i,'原終點','Original terminus',null,100+i,200+i,i===1?1:null);
    if(i<=2) db.prepare('INSERT INTO home_transport_pins(position,mode,bus_id) VALUES(?,?,?)').run(i,'bus','old:'+i);
  }
  db.exec(`INSERT INTO user_settings VALUES(1,'en');
    INSERT INTO bus_search_history VALUES('query:K65','K65',NULL,10);
    INSERT INTO bus_search_history VALUES('route:old:4','A34','old:4',11);
    INSERT INTO bus_route_cache VALUES('kmbLwb',1,'{"data":[]}');
    INSERT INTO bus_stop_cache VALUES('citybus','001303',2,'{"old":"payload"}');
    INSERT INTO bus_route_stop_cache VALUES('old-key',3,'{"old":"sequence"}');
    INSERT INTO nearby_bus_sources VALUES('kmbLwb','original source',4);
    INSERT INTO nearby_bus_stops VALUES('kmbLwb','A','舊站','Old stop','','',22.3,114.1);
    INSERT INTO facility_favorites VALUES('fehd','site-1','公廁','Toilet','toilets',5,6);
    INSERT INTO weather_cache VALUES('weather','en',7,8,'{"reading":0}');
    INSERT INTO weather_cache VALUES('kongdaily:alerts:weather:read:v1','zh-HK',7,8,'{"warning":{"version":"W1","readAt":8}}');
    INSERT INTO weather_cache VALUES('kongdaily:alerts:traffic:read:v1','zh-HK',9,10,'{"incident":{"version":"T1","readAt":10}}');
    INSERT INTO railway_favorites VALUES('mtr','TML','TIS','UP','屯馬綫','Tuen Ma Line','天水圍','Tin Shui Wai',9,10);
    INSERT INTO gmb_favorites VALUES('1:1:1:1',1,1,1,1,'NT','1','站','Stop','終點','Terminus',11);
    INSERT INTO ferry_favorites VALUES('hkkf:route:1:outbound','hkkf',1,'outbound',12);
    INSERT INTO tram_favorites VALUES('td:tram:stop:1',1,'',13);
    INSERT INTO home_transport_pins(position,mode,ferry_id) VALUES(3,'ferry','hkkf:route:1:outbound');
    INSERT INTO home_transport_pins(position,mode,tram_id) VALUES(4,'tram','td:tram:stop:1');
    INSERT INTO home_pin_v11_orphans VALUES(1,'bus','previous-orphan',NULL,NULL,'missing_favorite');`);
}
function temp(t) {const dir=mkdtempSync(join(tmpdir(),'kongdaily-fb08-upgrade-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return join(dir,'db.sqlite');}

for(const foreignKeys of [true,false]) test('FB-08 original v15 upgrades with all favorites and four mixed pins intact (foreign_keys='+Number(foreignKeys)+')',async t=>{
  const file=temp(t),h=harness({file,version15:true,foreignKeys});t.after(h.close);seed(h.db);
  const before=snapshot(h.db),oldSchema=clean(h.db.prepare("SELECT sql FROM sqlite_master WHERE name='home_transport_pins'").get());
  await h.load('database').getDatabase();
  assert.equal(h.db.prepare('PRAGMA user_version').get().user_version, 17);
  const after=snapshot(h.db);
  for(const name of Object.keys(before)) assert.deepEqual(after[name].map(row=>Object.fromEntries(Object.keys(before[name][0]??row).map(k=>[k,row[k]]))),before[name],name);
  assert(h.db.prepare('SELECT * FROM bus_favorites').all().every(r=>r.mtr_reference_id===null&&r.mtr_line_ref===null));
  assert.deepEqual(clean(h.db.prepare("SELECT sql FROM sqlite_master WHERE name='home_transport_pins'").get()),oldSchema);
  assert.deepEqual(h.db.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(h.db.prepare('PRAGMA foreign_keys').get().foreign_keys,Number(foreignKeys));
  assert.throws(()=>h.db.exec("UPDATE bus_favorites SET id='changed' WHERE id='old:1'"),/pinned/);
  assert.throws(()=>h.db.exec("INSERT INTO home_transport_pins(position,mode,bus_id) VALUES(5,'bus','old:1')"));
  const complete=snapshot(h.db);h.close();
  const restart=harness({file,foreignKeys});t.after(restart.close);await restart.load('database').getDatabase();
  assert.deepEqual(snapshot(restart.db),complete,'Repeated startup does not recopy or reset data');
  restart.db.exec("DELETE FROM ferry_favorites WHERE id='hkkf:route:1:outbound'; DELETE FROM tram_favorites WHERE id='td:tram:stop:1'");
  assert.deepEqual(restart.db.prepare('SELECT position FROM home_transport_pins ORDER BY position').all().map(row=>row.position),[1,2]);
});

for(const failAt of ['DROP TABLE nearby_bus_stops;','DROP TABLE bus_favorites;','PRAGMA user_version=16;','PRAGMA user_version=17;']) {
  test('FB-08 v15 migration failure rolls back all data and DDL at '+failAt,async t=>{
    const file=temp(t),h=harness({file,version15:true,failAt});t.after(h.close);seed(h.db);
    const rows=snapshot(h.db),schema=clean(h.db.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY name').all());
    await assert.rejects(h.load('database').getDatabase(),/Injected/);
    const raw=new DatabaseSync(file);raw.exec('PRAGMA foreign_keys=ON');
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version,15);
    assert.deepEqual(snapshot(raw),rows);
    assert.deepEqual(clean(raw.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY name').all()),schema);
    assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(),[]);raw.close();
    const retry=harness({file});t.after(retry.close);await retry.load('database').getDatabase();
    assert.equal(retry.db.prepare('PRAGMA user_version').get().user_version, 17);
    assert.equal(retry.db.prepare('SELECT count(*) n FROM home_transport_pins').get().n,4);
  });
}

test('FB-08 fresh v16 enforces MTR identity, original foreign keys and the existing four-pin rules',async t=>{
  const h=harness();t.after(h.close);await h.load('database').getDatabase();
  assert.equal(h.db.prepare('PRAGMA user_version').get().user_version, 17);
  assert.deepEqual(h.db.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(h.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.throws(()=>h.db.exec("INSERT INTO home_transport_pins(position,mode,bus_id) VALUES(1,'bus','missing')"),/Missing/);
  h.db.exec("INSERT INTO ferry_favorites VALUES('hkkf:route:1:outbound','hkkf',1,'outbound',1)");
  h.db.exec("INSERT INTO home_transport_pins(position,mode,ferry_id) VALUES(1,'ferry','hkkf:route:1:outbound')");
  h.db.exec("DELETE FROM ferry_favorites WHERE id='hkkf:route:1:outbound'");
  assert.equal(h.db.prepare('SELECT count(*) n FROM home_transport_pins').get().n,0);
});

test('FB-08 exact MTR favorite and Home bus pin round-trip ref/line/stop/seq without changing old favorites',async t=>{
  const h=harness();t.after(h.close);await h.load('database').getDatabase();
  const f=h.load('bus-favorites'),p=data.patterns.find(p=>p.number==='K65'&&p.direction==='outbound');
  const visit={target:target(),station:p.origin,destination:p.destination};
  await f.writeBusFavorites({type:'save',visit,pinToHome:true});
  const [saved]=await f.readBusFavorites();assert.deepEqual(saved.target,{...visit.target,repeatedStop:false});
  const href=f.favoriteEtaHref(saved);assert.deepEqual(h.load('bus-eta').readEtaTarget(href.params),saved.target);
  assert.equal((await h.load('home-transport-pins').readHomePins()).length,1);
  await f.writeBusFavorites({type:'save',visit,pinToHome:true});assert.equal((await f.readBusFavorites()).length,1);
  assert(!((await f.unavailableFavoriteIds([saved])).has(saved.id)));
  assert(h.db.prepare('SELECT mtr_reference_id,mtr_line_ref,service_type,nlb_route_id FROM bus_favorites').all()
    .every(r=>r.mtr_reference_id==='K65'&&r.mtr_line_ref==='K65_LFS'&&r.service_type===null&&r.nlb_route_id===null));
});

test('FB-08 all current static patterns retain official IDs, special paths, circular and one-way services',t=>{
  const h=harness();t.after(h.close);const {mtrBusRoutes}=h.load('mtr-bus-static');
  assert.equal(new Set(mtrBusRoutes.map(r=>r.number)).size,27);assert.equal(mtrBusRoutes.length,58);assert.equal(data.stops.length,719);
  assert.equal(data.patterns.reduce((n,p)=>n+p.stops.length,0),899);
  assert(mtrBusRoutes.every(r=>r.source==='mtrBus'&&r.serviceType===undefined));
  assert.equal(new Set(mtrBusRoutes.map(r=>r.lineRef)).size,58);
  const {indexBusRouteGroups,searchGroupedBusRoutes}=h.load('bus-route-groups'),groups=indexBusRouteGroups(mtrBusRoutes);
  const result=searchGroupedBusRoutes(mtrBusRoutes,'K65',groups);
  assert.deepEqual(result.slice(0,2).map(r=>r.route.number),['K65','K65']);assert.equal(result.filter(r=>r.route.number==='K65A').length,2);
  assert.equal(searchGroupedBusRoutes(mtrBusRoutes,'K65A',groups).length,2);
  assert(mtrBusRoutes.some(r=>r.number==='506'&&r.referenceId==='506-1'&&r.lineRef==='506_GG_TMS'));
  assert(mtrBusRoutes.some(r=>r.circular));
  const one=data.patterns.filter(p=>p.referenceId==='506-1');assert.equal(one.length,1);
  const added=data.patterns.filter(p=>p.number==='K66A');
  assert.deepEqual(added.map(p=>p.lineRef),['K66A_LP_TT','K66A_TT_LP']);
  assert.equal(added.reduce((n,p)=>n+p.stops.length,0),44);
});

test('K73 renumbering preserves a legacy pin and resolves its current visit without rewriting SQLite',async t=>{
  const h=harness();t.after(h.close);await h.load('database').getDatabase();
  const f=h.load('bus-favorites'),current=target('K73','inbound',6);
  assert.equal(current.stopId,'K73-D070');
  const legacy={...current,stopSeq:7};
  const visit={target:legacy,station:{zh:'',en:''},destination:{zh:'',en:''}};
  await f.writeBusFavorites({type:'save',visit,pinToHome:true});
  const [saved]=await f.readBusFavorites();
  assert.equal(saved.target.stopSeq,6);
  assert.equal(saved.id,f.busFavoriteId(current));
  assert.equal(h.db.prepare('SELECT stop_seq FROM bus_favorites').get().stop_seq,7);
  assert.equal(h.db.prepare('SELECT bus_id FROM home_transport_pins').get().bus_id,saved.id);
  await f.writeBusFavorites({type:'save',visit:{...visit,target:current}});
  assert.equal((await f.readBusFavorites()).length,1);
  assert.equal(f.favoriteEtaHref(saved).params.stopSeq,'6');
  assert.equal(h.requests.length,0);
});

test('FB-08 search, exact map and ETA navigation preserve K65 direction and real visit identity',t=>{
  const h=harness();t.after(h.close);const route=h.load('mtr-bus-static').mtrBusRoutes.find(r=>r.id==='MTR-BUS:K65:O');
  const {indexBusRouteGroups,searchGroupedBusRoutes}=h.load('bus-route-groups');
  const [result]=searchGroupedBusRoutes([route],'K65',indexBusRouteGroups([route]));
  assert.equal(h.load('global-search-navigation').searchResultDestination({kind:'bus_route',...result}).href.params.routeId,route.id);
  const choice=h.load('bus-route-map').readBusMapChoice(route,'outbound');assert.equal(choice.identity.lineRef,'K65_LFS');
  const pattern=h.load('mtr-bus-static').mtrBusPattern(choice.identity);
  const map=h.load('bus-route-map').buildBusMapStops(choice.identity,pattern.stops,new Map(),()=>undefined);
  assert.equal(map.markers.length,23);
  const href=h.load('nearby-stop-routes').nearbyRouteHref(target());
  assert.equal(href.params.routeId,'MTR-BUS:K65:O');assert.equal(href.params.stopId,'K65-U010');
});

test('FB-08 nearby SQLite source imports once, uses real coordinates and retains exact station services',async t=>{
  const h=harness();t.after(h.close);await h.load('database').getDatabase();
  const n=h.load('nearby-bus-data'),r=h.load('nearby-stop-routes');await n.prepareNearbyBusIndex();
  const first=h.load('mtr-bus-static').mtrBusStop('K65-U010');
  const stops=await n.readNearbyBusStops(first.coordinate,300);
  const own=stops.find(s=>s.source==='mtrBus'&&s.stop_id==='K65-U010');assert(own&&own.distance===0);
  assert.equal(h.db.prepare("SELECT count(*) n FROM nearby_bus_stops WHERE source='mtrBus'").get().n,719);
  const routes=await r.readNearbyRoutes(stops);assert(routes.some(r=>r.route.target.lineRef==='K65_LFS'&&r.route.target.stopSeq===1));
  const station=await r.readStationRoutes('mtrBus','K65-U010');assert(station.routes.every(r=>r.target.stopId==='K65-U010'));
  const cached=await n.prepareNearbyBusIndex();assert(cached.some(s=>s.source==='mtrBus'));assert.equal(h.requests.length,0);
});

test('FB-08 recorded K65/506 ETA uses first-stop departure and exact lineRef; K65A alert remains empty',t=>{
  const h=harness();t.after(h.close);const eta=h.load('bus-eta');
  for(const number of ['K65','506']) {
    const first=target(number,'inbound');const parsed=eta.parseEta(first,real[number],now);
    assert(parsed.entries.length>0);assert(parsed.entries.every(e=>e.mtrBus.kind==='departure'&&e.arrivalAt<now+108000*1000));
    const middle=eta.parseEta(target(number,'inbound',2),real[number],now);
    assert(middle.entries.length>0);assert(middle.entries.every(e=>e.mtrBus.kind==='arrival'&&e.mtrBus.lineRef===first.lineRef));
    const copy=h.load('i18n').messages.en.busEta;
    assert.match(eta.etaEntryNotes(parsed.entries[0],'en',copy),/Departure from first stop/);
    assert.match(eta.etaEntryNotes(parsed.entries[0],'en',copy),/Scheduled estimate/);
  }
  assert.equal(eta.parseEta(target('K65A'),real.K65A,now).entries.length,0);
});

test('FB-08 invalid, departed, placeholder, wrong-line and suspended estimates never become usable ETA',t=>{
  const h=harness();t.after(h.close);const parse=h.load('bus-eta').parseEta;
  const payload=clean(real.K65);const stop=payload.busStop.find(s=>s.busStopId==='K65-D010'),bus=stop.bus[0];
  stop.bus=[{...bus,departureTimeInSecond:'108000'},{...bus,departureTimeInSecond:'-1'},
    {...bus,departureTimeInSecond:'0',departureTimeText:'已離開'}, {...bus,lineRef:'K65A_TSWS'},
    {...bus,departureTimeInSecond:'0',departureTimeText:'即將開出',isScheduled:'0'}];
  let parsed=parse(target('K65','inbound'),payload,now);assert.equal(parsed.entries.length,1);assert.equal(parsed.entries[0].mtrBus.scheduled,false);
  stop.isSuspended='1';assert.equal(parse(target('K65','inbound'),payload,now).entries.length,0);
  assert.equal(parse({...target('K65','inbound'),lineRef:'K65_LFS'},real.K65,now).match,'unmatched');
});

test('FB-08 route/language POST sharing, individual cancellation, expiry and provider backoff are bounded',async t=>{
  const h=harness();t.after(h.close);let time=now;const calls=[];
  const request=(number,locale,signal)=>new Promise((resolve,reject)=>calls.push({number,locale,signal,resolve,reject}));
  const read=h.load('mtr-bus-eta').createMtrBusClient({request,now:()=>time});
  const a=new AbortController(),b=new AbortController();const one=read('K65','zh-HK',a.signal),two=read('K65','zh-HK',b.signal);
  assert.equal(calls.length,1);const aborted=assert.rejects(one);a.abort();await aborted;assert(!calls[0].signal.aborted);
  calls[0].resolve(real.K65);const reading=await two;
  assert.equal(await read('K65','zh-HK',new AbortController().signal),reading);
  time+=61_000;const fresh=read('K65','zh-HK',new AbortController().signal);assert.equal(calls.length,2);calls[1].resolve(real.K65);await fresh;
  const english=read('K65','en',new AbortController().signal);assert.equal(calls.length,3);calls[2].resolve(real.K65);await english;
  time+=61_000;const limited=read('K65','en',new AbortController().signal);
  calls[3].reject(new (h.load('bus-data').BusFeedError)('http',429));await assert.rejects(limited);
  await assert.rejects(read('506','en',new AbortController().signal));assert.equal(calls.length,4);
});

test('FB-08 production client sends only routeName/language JSON and shares multiple selected stops',async t=>{
  const h=harness();t.after(h.close);const eta=h.load('bus-eta');const signal=new AbortController().signal;
  const a=eta.fetchMtrBusEta(target(),'en',signal),b=eta.fetchMtrBusEta(target('K65','outbound',2),'en',signal);
  assert.equal(h.requests.length,1);
  const request=h.requests[0];assert.equal(request.url,'https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule');
  assert.equal(request.options.method,'POST');assert.deepEqual(JSON.parse(request.options.body),{language:'en',routeName:'K65'});
  request.resolve(real.K65);const values=await Promise.all([a,b]);assert.equal(values[0].target.stopSeq,1);assert.equal(values[1].target.stopSeq,2);
});

for(const locale of ['zh-HK','en']) test('FB-08 actual details keep K65/K65A direction, map and boarding identity ('+locale+')',async t=>{
  const h=require('./helpers/bus-variant-harness.cjs').harness(locale);t.after(h.close);
  const routes=h.load('mtr-bus-static').mtrBusRoutes;h.routes.push(...routes);
  const {routeStopKey}=h.load('bus-stops');
  for(const route of routes) {
    const identity={source:'mtrBus',number:route.number,direction:route.direction,referenceId:route.referenceId,lineRef:route.lineRef};
    h.sequences[routeStopKey(identity)]={loading:false,snapshot:{stops:h.load('mtr-bus-static').mtrBusPattern(identity).stops,fetchedAt:Date.now()}};
  }
  await h.mount('MTR-BUS:K65:O',{stopId:'K65-U010',stopSeq:'1'});
  assert.equal(h.names('TimelineRow').length,23);
  const card=h.names('SelectedStopCard')[0];assert.equal(card.props.visit.target.lineRef,'K65_LFS');
  const text=n=>typeof n==='string'?n:Array.isArray(n)?n.map(text).join(' '):n?.props?text(n.props.children):'';
  assert(text(h.tree).includes(h.load('i18n').messages[locale].busEta.nextDeparture));
  const map=h.nodes().find(n=>n.props.accessibilityLabel===h.load('i18n').messages[locale].busMap.open);map.props.onPress();
  assert.equal(h.maps.at(-1).params.routeId,'MTR-BUS:K65:O');
  h.direction('inbound');assert.equal(h.names('TimelineRow').length,19);assert(!h.names('SelectedStopCard').length);
  const other=require('./helpers/bus-variant-harness.cjs').harness(locale);t.after(other.close);other.routes.push(...other.load('mtr-bus-static').mtrBusRoutes);
  other.sequences=h.sequences;await other.mount('MTR-BUS:K65A:I');assert.equal(other.names('TimelineRow').length,11);
});
