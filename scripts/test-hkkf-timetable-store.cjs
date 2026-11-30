const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');
const seed = require('../assets/data/hkkf-preview.json');
const fixture = require('./fixtures/hkkf-api.json');
const modules = new Map();
function load(name) {
  if (modules.has(name)) return modules.get(name);
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(join(__dirname, '../src', name + '.ts'), 'utf8'),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('module', 'exports', 'require', code)(module, module.exports, id => load(id.slice(2)));
  modules.set(name, module.exports); return module.exports;
}
const { createHkkfTimetableStore, hkkfTableExpired } = load('hkkf-timetable-store');
const { createHkkfClient } = load('hkkf-client');
const { homeFerrySchedule } = (() => {
 const code = ts.transpileModule(readFileSync(join(__dirname, '../src/home-ferry-schedule.ts'), 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
 const module={exports:{}};
 new Function('module','exports','require',code)(module,module.exports,id=>id.includes('assets/')?seed:load(id.slice(2)));
 return module.exports;
})();
const at = value => Date.parse(value + '+08:00');
const key = 'hkkf:route:3:outbound';
function harness(options = {}) {
 let time = at(options.date ?? '2026-11-30T12:20:00');
 let calls = 0, writes = 0;
 const disk = options.disk ?? new Map();
 const storage = { async getItem(k) { if(options.readFail) throw Error(); return disk.get(k) ?? null; },
   async setItem(k,v) { writes++; if(options.writeFail) throw Error(); disk.set(k,v); } };
 const client = createHkkfClient({ enabled:true, timeoutMs:20, clock:()=>({wall:time,monotonic:time}), request:async url => {
  calls++;
  if(options.response) return options.response(url);
  const parts=url.split('/').slice(-2).join('/');
  const csv=readFileSync(join(__dirname,'fixtures/hkkf-source/timetable-'+parts.replace('/','-')+'.body'),'utf8');
  return new Response(options.csv ? options.csv(csv) : csv, {status:200});
 }});
 const make = () => createHkkfTimetableStore({ seed, storage, read: options.read ?? client.readTimetable,
   now:()=>time, storageTimeoutMs:20, requestTimeoutMs:40 });
 return {store:make(), make, disk, calls:()=>calls,writes:()=>writes, advance:ms=>{time+=ms;},time:()=>time};
}

test('Timetable seed covers all eight directions; fresh local read is immediate and avoids network', async()=>{
 const h=harness();
 for(let route=1;route<=4;route++) for(const bound of ['inbound','outbound']) {
  assert.ok(h.store.get(route,bound).record.table.entries.length);
  await h.store.refresh(route,bound);
 }
 assert.equal(h.calls(),0); assert.equal(h.writes(),0);
 assert.equal(h.store.get(3,'outbound').hydrated,true);
});

test('Seven HK calendar days expire at midnight; verified online data persists and restores across restart', async()=>{
 const h=harness({date:'2026-12-07T00:00:00'});
 const before=h.store.get(3,'outbound').record;
 assert.equal(hkkfTableExpired(before,h.time()-1),false);
 assert.equal(hkkfTableExpired(before,h.time()),true);
 assert.equal(homeFerrySchedule({id:key},h.time(),before).kind,'expired');
 await h.store.refresh(3,'outbound');
 const after=h.store.get(3,'outbound').record;
 assert.equal(h.calls(),1); assert.equal(h.writes(),1);
 assert.equal(hkkfTableExpired(after,h.time()),false);
 assert.equal(after.officialUpdatedAt,null); assert.equal(after.effectiveDates,null);
 assert.equal(homeFerrySchedule({id:key},h.time(),after).kind,'ready');
 const restarted=h.make(); await restarted.refresh(3,'outbound');
 assert.equal(JSON.stringify(restarted.get(3,'outbound').record),JSON.stringify(after));
 assert.equal(h.calls(),1,'fresh persistent cache prevents another download');
 h.advance(7*86400000); await restarted.refresh(3,'outbound');
 assert.equal(h.calls(),2,'not permanently expired after the first installation week');
});

test('Manual updates bypass daily freshness, deduplicate concurrent readers and respect 15 minute cooldown', async()=>{
 const h=harness(); let changes=0;
 h.store.subscribe(()=>changes++);
 await Promise.all(Array.from({length:12},()=>h.store.refresh(3,'outbound',true)));
 assert.equal(h.calls(),1); assert.equal(h.writes(),1); assert.ok(changes>0);
 await h.store.refresh(3,'outbound',true); assert.equal(h.calls(),1);
 h.advance(15*60000); await h.store.refresh(3,'outbound',true); assert.equal(h.calls(),2);
});

test('Home and detail share successful timetable changes, without modifying official service rules', async()=>{
 const h=harness({csv:csv=>csv.replace("'13:10'","'13:11'")});
 await h.store.refresh(3,'outbound',true);
 assert.equal(homeFerrySchedule({id:key},h.time(),h.store.get(3,'outbound').record).next.time,'13:11');
 const restarted=h.make(); await restarted.hydrate(3,'outbound');
 assert.equal(homeFerrySchedule({id:key},h.time(),restarted.get(3,'outbound').record).next.time,'13:11');
});

test('Invalid CSV, incomplete days, unknown remarks and wrong identities never overwrite the last valid cache', async()=>{
 for(const csv of [()=>'',s=>s.split(/\r?\n/)[0]+'\n',s=>s.replace('3,outbound,','3,inbound,'),s=>s.replace('Last Sailing','Suspended until 2030-01-01'),s=>s.replace("'13:10'","'25:10'"),s=>s.replace("'13:10'","'13:10', '13:10'")]) {
  const h=harness({csv}); const old=h.store.get(3,'outbound').record;
  await h.store.refresh(3,'outbound',true);
  assert.equal(h.store.get(3,'outbound').record,old); assert.equal(h.writes(),0);
  assert.ok(h.store.get(3,'outbound').issue); assert.equal(h.store.get(3,'outbound').busy,false);
 }
});

test('429, 500, network and body timeout settle without destroying cache or causing retry storms', async()=>{
 for(const [response,issue] of [
  [()=>new Response('',{status:429,headers:{'retry-after':'120'}}),'rateLimited'],
  [()=>new Response('',{status:500}),'http'],
  [()=>{throw Error('offline');},'network'],
  [()=>new Promise(()=>{}),'timeout'],
  [()=>({status:200,headers:new Headers(),text:()=>new Promise(()=>{})}),'timeout'],
 ]) {
  const h=harness({response}); const old=h.store.get(3,'outbound').record;
  await h.store.refresh(3,'outbound',true);
  assert.equal(h.store.get(3,'outbound').issue,issue);
  assert.equal(h.store.get(3,'outbound').busy,false);
  assert.equal(h.store.get(3,'outbound').record,old);
  await h.store.refresh(3,'outbound',true); assert.equal(h.calls(),1);
 }
});

test('Atomic persistence failure and malformed disk cache preserve seed; storage cannot leave infinite loading', async()=>{
 const h=harness({writeFail:true}); const old=h.store.get(3,'outbound').record;
 await h.store.refresh(3,'outbound',true);
 assert.equal(h.store.get(3,'outbound').record,old);
 assert.equal(h.store.get(3,'outbound').issue,'storage'); assert.equal(h.disk.size,0);
 const broken=harness({disk:new Map([[key,'{"format":1}']])});
 await broken.store.hydrate(3,'outbound'); assert.equal(broken.store.get(3,'outbound').issue,'storage');
 await broken.store.refresh(3,'outbound',true); assert.equal(broken.store.get(3,'outbound').issue,undefined);
 const stuck=createHkkfTimetableStore({seed,storage:{getItem:()=>new Promise(()=>{}),setItem:()=>new Promise(()=>{})},
 read:async()=>{throw Error();},now:h.time,storageTimeoutMs:5});
 await stuck.hydrate(3,'outbound'); assert.equal(stuck.get(3,'outbound').hydrated,true);
});

test('Timetable selection retains HK holidays, civil-date rollover and no next-day substitution', async()=>{
 const h=harness({date:'2026-12-25T12:16:00'}); await h.store.refresh(3,'outbound');
 const record=h.store.get(3,'outbound').record;
 assert.equal(homeFerrySchedule({id:key},h.time(),record).next.time,'12:45');
 assert.equal(homeFerrySchedule({id:key},at('2026-12-25T23:59:00'),record).kind,'ended');
 const early=harness({date:'2026-12-01T00:01:00'}); await early.store.refresh(3,'outbound');
 assert.equal(homeFerrySchedule({id:key},early.time(),early.store.get(3,'outbound').record).next.serviceDate,'2026-11-30');
});

test('All eight online direction resources validate, retain 324 sailings and merge duplicate favorites',async()=>{
 const h=harness(); const services=[];
 for(let route=1;route<=4;route++)for(const bound of ['inbound','outbound'])services.push([route,bound]);
 await Promise.all(services.flatMap(([r,b])=>[h.store.refresh(r,b,true),h.store.refresh(r,b,true)]));
 assert.equal(h.calls(),8);assert.equal(h.writes(),8);
 assert.equal(services.reduce((n,[r,b])=>n+h.store.get(r,b).record.table.entries.length,0),324);
 for(const [r,b] of services)assert.equal(h.store.get(r,b).issue,undefined);
});

test('Existing persisted timetable survives a failed update and later recovers without clearing other directions',async()=>{
 let fail=false;
 const h=harness({response:url=>new Response(fail?'invalid CSV':readFileSync(join(__dirname,'fixtures/hkkf-source/timetable-'+url.split('/').slice(-2).join('-')+'.body'),'utf8'))});
 await h.store.refresh(3,'outbound',true);await h.store.refresh(3,'inbound',true);
 const saved=h.disk.get(key),other=h.disk.get('hkkf:route:3:inbound');
 fail=true;h.advance(7*86400000);await h.store.refresh(3,'outbound');
 assert.equal(h.disk.get(key),saved);assert.equal(h.disk.get('hkkf:route:3:inbound'),other);
 assert.equal(hkkfTableExpired(h.store.get(3,'outbound').record,h.time()),true);
 fail=false;h.advance(60000);await h.store.refresh(3,'outbound');
 assert.equal(h.store.get(3,'outbound').issue,undefined);
 assert.equal(hkkfTableExpired(h.store.get(3,'outbound').record,h.time()),false);
});

test('Verified cache restores from a real SQLite file, with atomic failed writes leaving the old row intact',async()=>{
 const {DatabaseSync}=require('node:sqlite'),{mkdtempSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os');
 const dir=mkdtempSync(join(tmpdir(),'hkkf-cache-test-')),file=join(dir,'cache.db');
 let db=new DatabaseSync(file),fail=false;
 db.exec('CREATE TABLE storage (key TEXT PRIMARY KEY NOT NULL, value TEXT)');
 const storage={async getItem(key){return db.prepare('SELECT value FROM storage WHERE key=?').get(key)?.value??null;},
  async setItem(key,value){db.exec('BEGIN');try{db.prepare('INSERT INTO storage VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,value);if(fail)throw Error();db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}}};
 let time=at('2026-12-07T12:20:00');
 const read=async()=>({payload:{kind:'ready',data:seed.timetables[key],source:{kind:'operatorTimetable',url:'https://www.hkkfeta.com/opendata/time_table/3/outbound',fetchedAt:time}},receivedAt:{wall:time,monotonic:time},serverNow:time,retryAt:time+900000});
 const make=()=>createHkkfTimetableStore({seed,storage,read,now:()=>time});
 try {
  const first=make();await first.refresh(3,'outbound');const old=await storage.getItem(key);
  db.close();db=new DatabaseSync(file);
  const restarted=make();await restarted.hydrate(3,'outbound');assert.equal(JSON.stringify(restarted.get(3,'outbound').record),old);
  time+=86400000;fail=true;await restarted.refresh(3,'outbound');
  assert.equal(await storage.getItem(key),old);assert.equal(restarted.get(3,'outbound').issue,'storage');
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});

test('Revalidating an in-memory HTTP sample does not renew its acquisition-based seven-day window',async()=>{
 const fetched=at('2026-11-30T23:59:00'),verified=at('2026-12-01T00:01:00');
 const store=createHkkfTimetableStore({seed,now:()=>verified,
  storage:{async getItem(){return null;},async setItem(){}},
  read:async()=>({payload:{kind:'ready',data:seed.timetables[key],source:{kind:'operatorTimetable',url:'https://www.hkkfeta.com/opendata/time_table/3/outbound',fetchedAt:fetched}},receivedAt:{wall:fetched,monotonic:0},serverNow:fetched,retryAt:900000})});
 await store.refresh(3,'outbound',true);const record=store.get(3,'outbound').record;
 assert.equal(record.fetchedAt,fetched);assert.equal(record.validatedAt,verified);
 assert.equal(hkkfTableExpired(record,at('2026-12-07T00:00:00')),true);
 assert.equal(record.officialUpdatedAt,null);
});

test('Cancellation during disk hydration prevents a background download without cancelling another page',async()=>{
 let release,calls=0;
 const read=async()=>{calls++;return{payload:{kind:'ready',data:seed.timetables[key],source:{kind:'operatorTimetable',url:'https://www.hkkfeta.com/opendata/time_table/3/outbound',fetchedAt:at('2026-12-07T12:20:00')}},receivedAt:{wall:0,monotonic:0},serverNow:0,retryAt:0};};
 const make=()=>createHkkfTimetableStore({seed,now:()=>at('2026-12-07T12:20:00'),read,
 storage:{getItem:()=>new Promise(done=>{release=done;}),async setItem(){}}});
 let store=make(),controller=new AbortController();
 const cancelled=store.refresh(3,'outbound',true,controller.signal);controller.abort();release(null);await cancelled;
 assert.equal(calls,0);assert.equal(store.get(3,'outbound').busy,false);
 store=make();controller=new AbortController();
 const first=store.refresh(3,'outbound',true,controller.signal);
 const second=store.refresh(3,'outbound',true,new AbortController().signal);
 controller.abort();release(null);await Promise.all([first,second]);
 assert.equal(calls,1);assert.equal(store.get(3,'outbound').issue,undefined);
});
