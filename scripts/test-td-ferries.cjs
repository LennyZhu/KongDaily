const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { harness } = require('./helpers/mtr-bus-harness.cjs');
const snapshot = require('../assets/data/td-ferries.json');

test('licensed network: identities, search, schedules, calendar and boarding locations', t => {
  const h=harness();t.after(h.close);
  const td=h.load('td-ferries'), nearby=h.load('nearby-hkkf');
  assert.equal(td.tdRoutes.length,21);
  for(const [term,id] of [['天星',7030],['Cheung Chau',7005],['屯門',7025],['水上的士',7000037],['大廟灣',99001]]) {
    assert.ok(nearby.readHkkfCatalogue(term,'routes').some(r=>r.service.operatorRouteId===String(id)));
  }
  for(const s of snapshot.routes)for(const p of s.patterns){
    const d=td.tdDirection(s,p);
    assert.ok(td.tdService(s.operator,String(s.id),p.id));
    assert.ok(!td.tdService('hkkf',String(s.id),p.id));
    const point=td.tdPier(d.originPierId);
    assert.ok(nearby.nearbyHkkfRows(point,0,'routes').some(r=>r.id===d.routeId+':'+p.id));
    if(p.boarding)assert.equal(td.tdNext(p,Date.parse('2026-12-25T06:00+08:00')),undefined);
    if(!p.boarding && s.id!==99001)assert.ok(td.tdTables(p).length);
  }
  const star=td.tdService('star','7030').patterns[0];
  assert.equal(td.tdNext(star,Date.parse('2026-12-22T06:00+08:00')),undefined);
  const cc=td.tdService('sunFerry','7005').patterns[0];
  const next=iso=>td.tdNext(cc,Date.parse(iso+'+08:00'));
  assert.equal(next('2026-12-25T05:00'),390);
  assert.equal(next('2026-12-24T05:00'),370);
  assert.equal(next('2026-12-25T00:10'),30);
  assert.equal(next('2027-08-25T00:10'),undefined);
  assert.equal(td.tdClock(1470,'zh-HK'),'翌日 00:30');
  assert.ok(td.tdTables(cc).find(d=>d.id==='287').day.times.includes(1110));
  assert.deepEqual(h.requests,[]);
});

async function v17(t,failAt) {
  const h=harness({version15:true,failAt});t.after(h.close);
  const db=h.db, tx={execAsync:async sql=>db.exec(sql),getFirstAsync:async sql=>db.prepare(sql).get()??null};
  db.exec('BEGIN');
  await h.load('database-mtr-bus-migration').migrateMtrBusSchema(tx);
  await h.load('database-restaurant-migration').migrateRestaurantFavorites(tx);
  for(let i=1;i<=4;i++){
    const key='hkkf:route:'+i+':inbound';
    db.prepare("INSERT INTO ferry_favorites VALUES(?,'hkkf',?,'inbound',?)").run(key,i,i);
    db.prepare("INSERT INTO home_transport_pins(position,mode,ferry_id) VALUES(?,'ferry',?)").run(i,key);
  }
  db.exec('COMMIT');
  return h;
}
const rows=db=>['home_transport_pins','ferry_favorites'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY 1').all());
for(const fail of ['DROP TABLE ferry_favorites;', 'PRAGMA user_version=18;'])test('v17 rollback at '+fail,async t=>{
  const h=await v17(t,fail),before=rows(h.db);
  await assert.rejects(h.load('database').getDatabase(),/Injected/);
  const db=new DatabaseSync(h.file);
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version,17);
    assert.deepEqual(rows(db),before);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  }finally{db.close();}
});
test('v18 preserves four pins, separates operators and persists new boarding identity',async t=>{
  const h=await v17(t),before=rows(h.db);
  await h.load('database').getDatabase();
  assert.deepEqual(rows(h.db),before);
  const store=h.load('ferry-favorites'),s=h.load('td-ferries').tdService('star','7030');
  const f=store.tdFavorite(s,s.patterns[0].id);
  assert.equal(await store.setFerryFavorite({...f,operatorId:'sunFerry'},true),'failed');
  assert.equal(await store.setFerryFavorite(f,true,true),'limit');
  assert.equal(await store.setFerryFavorite(store.ferryFavorite(4,'inbound'),false),'ok');
  assert.equal(await store.setFerryFavorite(f,true,true),'ok');
  const after=rows(h.db);
  assert.equal(after[0].length,4);
  assert.equal(after[0][3].ferry_id,f.id);
  const retry=harness({file:h.file});t.after(retry.close);
  await retry.load('database').getDatabase();
  assert.deepEqual(rows(retry.db),after);
  assert.throws(()=>retry.db.exec("UPDATE ferry_favorites SET direction_id='oops'"),/immutable/);
  assert.equal(await retry.load('ferry-favorites').setFerryFavorite(f,false),'ok');
  assert.equal(rows(retry.db)[0].length,3);
  assert.deepEqual(retry.db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('Star frequency is a calendar-aware band, fixed times retain tomorrow and expiry',t=>{
  const h=harness();t.after(h.close);
  const td=h.load('td-ferries'),star=td.tdService('star','7030').patterns[0];
  const plan=(p,s)=>td.tdPlan(p,Date.parse(s+'+08:00'),'en');
  assert.deepEqual(plan(star,'2026-12-27T11:18'),{label:'Scheduled frequency now',value:'Every 6–8 min'});
  assert.equal(plan(star,'2026-12-24T21:00').value,'Every 10–12 min');
  assert.equal(plan(star,'2026-12-25T21:00').value,'Every 6–8 min');
  assert.equal(plan(star,'2026-12-25T23:30'),undefined);
  assert.equal(plan(star,'2027-03-20T11:18'),undefined);
  const cc=td.tdService('sunFerry','7005').patterns[0];
  assert.equal(plan(cc,'2026-12-27T11:24').value,'11:30');
  assert.equal(plan(cc,'2026-12-24T23:58').value,'Next day 00:30');
});

test('Sun Ferry: eight verified directions only, nulls, stale, invalid and opposite variants isolated',async t=>{
  const h=harness();t.after(h.close);
  const td=h.load('td-ferries'), sun=h.load('sun-ferry'), ferry=h.load('ferry-data');
  const allowed=td.tdRoutes.flatMap(r=>r.directions).filter(d=>{
    const s=td.tdService(d.operatorId,d.operatorRouteId);
    return sun.sunCode(s,s.patterns.find(p=>p.id===d.directionId));
  });
  assert.equal(allowed.length,8);
  const stamp='2026-12-27T11:24:06+08:00';
  const clock=()=>({wall:Date.parse(stamp),monotonic:0});
  const sent=[];
  const reader=sun.createSunReader({enabled:true,clock,request:async url=>{
    sent.push(url);
    const row={routecode:'CECC',date_timestamp:stamp,depart_time:'10:30',eta:'11:25'};
    return new Response(JSON.stringify({type:'ETA',generated_timestamp:stamp,data:[
      {...row,routecode:'CECCH',depart_time:'11:00',eta:'11:33'},row,
      {...row,routecode:'CCCE'}, {...row,eta:'00:00'}, {...row,eta:'25:00'},
      {...row,eta:null,rmk_tc:'測試備註'}, {...row,data_timestamp:'2026-12-27T10:30:00+08:00'}
    ]}));
  }});
  const d=allowed[0];
  await Promise.all([reader(d),reader(d)]);
  const sample=await reader(d);
  assert.deepEqual(sent,['https://www.sunferry.com.hk/eta/?route=CECC']);
  const view=ferry.ferryEtaView(sample,clock());
  assert.deepEqual(view.arrivals.map(a=>a.sessionTime),['10:30','11:00']);
  assert.equal(view.source.remarks[0].en,'測試備註');
  assert.equal(ferry.ferryEtaView(sample,{...clock(),monotonic:120000}).kind,'stale');
  assert.equal((await reader({...d,destinationPierId:d.originPierId})).payload.kind,'mappingMismatch');
  assert.equal((await reader(td.tdRoutes[0].directions[0])).payload.kind,'invalidInput');
  assert.equal(sent.length,1);
});

test('Sun Ferry cross-midnight arrival needs a matching sailing, 403 stops requests',async t=>{
  const h=harness();t.after(h.close);
  const td=h.load('td-ferries'),sun=h.load('sun-ferry');
  const d=td.tdRoutes.find(s=>s.operatorRouteId==='7005').directions[0];
  const stamp='2026-12-24T23:58:00+08:00';
  const reader=sun.createSunReader({enabled:true,request:async()=>new Response(JSON.stringify({
    type:'ETA',generated_timestamp:stamp,data:['23:45','23:46'].map(depart_time=>({
      routecode:'CECC',date_timestamp:stamp,depart_time,eta:'00:35'
    }))
  }))});
  const result=await reader(d);
  assert.deepEqual(result.payload.data.map(a=>a.arrivalAt),[Date.parse('2026-12-25T00:35:00+08:00')]);
  let calls=0;
  const denied=sun.createSunReader({enabled:true,request:async()=>{calls++;return new Response('',{status:403})}});
  await denied(d);await denied(d);assert.equal(calls,1);
});
