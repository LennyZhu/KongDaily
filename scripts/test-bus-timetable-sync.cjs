const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHash } = require('node:crypto');
const { harness } = require('./helpers/mtr-bus-harness.cjs');
const { timetableFiles } = require('../website/bus-timetables.cjs');
const seed = require('../assets/data/bus-timetables.json');
const origin = require('../website/release.json').origin;
const day = 86400000;
const revision = (updatedOn='2026-12-24') => ({ ...seed, updatedOn, serviceUpdatedOn: updatedOn });
const key = '["kmbLwb","A34","inbound","1"]';
const id = {source:'kmbLwb',number:'A34',direction:'inbound',serviceType:'1'};
function fixture(t, disk=new Map()) {
  const h = harness(); t.after(h.close);
  const b = h.load('bus-timetable');
  const opts = { disk, calls:[], b, files:timetableFiles(revision()), now:Date.parse('2026-12-27T08:00:00+08:00') };
  const storage = {
    async getItem(k){return disk.get(k)??null;},
    async setItem(k,v){if(opts.failWrite && k==='verified-v1')throw Error('Storage full');disk.set(k,v);}
  };
  const request = async (url,options) => {
    opts.calls.push(url);
    assert.equal(options.credentials,'omit');
    if(opts.fetch)return opts.fetch(url,options);
    return new Response(opts.files.get(url.slice(origin.length+1)),{headers:{'content-type':'application/json'}});
  };
  const sync = h.load('bus-timetable-sync').createTimetableSync({seed,storage,request,clock:()=>opts.now,publish:b.publishTimetables,onFailure:b.setTimetableFailure});
  return Object.assign(opts,sync);
}

test('foreground dedup, real website format, atomic replacement, HK service calendars and offline restart',async t=>{
  const f=fixture(t);
  const input=structuredClone(revision());
  input.records[key].days['511'].fixed=[90000]; // synthetic next-day departure
  input.records[key].days['511'].frequency=[];
  f.files=timetableFiles(input);
  let notified=0;
  const off=f.b.observeTimetables(()=>notified++);
  const first=f.refresh();assert.equal(first,f.refresh());await first;
  assert.deepEqual(f.calls,[origin+'/bus/v1/manifest.json',origin+'/bus/v1/timetable.json']);
  assert.equal(notified,1);off();
  assert.deepEqual(f.b.readBusTimetable(id,undefined,f.now).record.days['511'].fixed,[90000]);
  assert.equal(f.b.readBusTimetable(id,{stops:[]},f.now).status,'changed');
  assert.equal(f.b.readBusService(id,undefined,f.now).signature,seed.services[key].signature);
  assert.equal(f.b.calendarServes(f.b.busTimetableData().calendars['480'],'2026-12-25'),true);
  await f.refresh();assert.equal(f.calls.length,2);
  const restart=fixture(t,f.disk);
  restart.fetch=()=>{throw Error('offline');};
  await restart.refresh();
  assert.equal(restart.calls.length,0);
  assert.equal(restart.b.busTimetableData().updatedOn,input.updatedOn);
  restart.now+=day;await restart.refresh();assert.equal(restart.calls.length,1);
  assert.equal(restart.b.busTimetableData().updatedOn,input.updatedOn);
  const local=restart.b.readBusTimetable(id,undefined,restart.now);
  assert(local.downloaded && local.updateFailed && local.status==='available');
  assert.equal(restart.b.readBusTimetable(id,undefined,restart.now+45*day).status,'stale');
});

test('same date skips body, older revisions, HTTP errors and write failure preserve last verified data',async t=>{
  const f=fixture(t);
  f.files=timetableFiles(seed);await f.refresh();assert.equal(f.calls.length,1);
  f.now+=day;f.files=timetableFiles(revision());await f.refresh();
  const saved=f.disk.get('verified-v1');assert(saved);
  f.now+=day;f.files=timetableFiles(seed);await f.refresh();assert.equal(f.calls.length,4);
  f.now+=day;f.failWrite=true;f.files=timetableFiles(revision('2026-12-26'));await f.refresh();
  f.now+=day;f.fetch=()=>new Response('',{status:429});await f.refresh();
  const calls=f.calls.length;await f.refresh();assert.equal(f.calls.length,calls);
  assert.equal(f.disk.get('verified-v1'),saved);
  assert.equal(f.b.busTimetableData().updatedOn,'2026-12-24');
});

test('reject wrong network, signature, SHA, calendar, TD direction, future and truncated data',async t=>{
  const f=fixture(t);
  for(const scenario of ['network','signature','sha','calendar','direction','future','truncated']){
    const files=f.files=timetableFiles(revision());
    const meta=JSON.parse(files.get('bus/v1/manifest.json'));
    const data=JSON.parse(files.get('bus/v1/timetable.json'));
    const row=data.rows.find(row=>row[0]===key);
    if(scenario==='network')meta.network[0]='0'.repeat(64);
    if(scenario==='future')meta.updatedOn='2099-01-01';
    if(scenario==='calendar')data.calendars['511'].exceptions.push(['20260230',1]);
    if(scenario==='signature')row[1]++;
    if(scenario==='direction')row[5][0][2]='1';
    const body=Buffer.from(JSON.stringify(data));
    meta.bytes=body.length;
    meta.sha256=scenario==='sha'?'0'.repeat(64):createHash('sha256').update(body).digest('hex');
    files.set('bus/v1/manifest.json',Buffer.from(JSON.stringify(meta)));
    files.set('bus/v1/timetable.json',scenario==='truncated'?body.subarray(0,120):body);
    await f.refresh();
    assert.equal(f.b.busTimetableData().updatedOn,seed.updatedOn,scenario);
    assert(!f.disk.has('verified-v1'));f.now+=day;
  }
});

test('corrupt disk bypasses cooldown, pause settles a stuck transport and foreground retries',async t=>{
  const disk=new Map([['verified-v1','{']]);
  const f=fixture(t,disk);
  let signal;
  f.fetch=(_,options)=>{signal=options.signal;return new Promise(()=>{});};
  const work=f.refresh();await new Promise(setImmediate);
  f.pause();await work;assert(signal.aborted);
  assert.equal(f.b.busTimetableData().updatedOn,seed.updatedOn);
  delete f.fetch;await f.refresh();
  assert.equal(f.b.busTimetableData().updatedOn,'2026-12-24');
  disk.set('verified-v1','broken');
  const restart=fixture(t,disk);restart.fetch=()=>{throw Error('offline');};await restart.refresh();
  assert.equal(restart.calls.length,1);assert.equal(restart.b.busTimetableData().updatedOn,seed.updatedOn);
});

test('website rejects incompatible catalogue and coverage collapse',()=>{
  assert.throws(()=>timetableFiles({...revision(),sha256:{}}));
  assert.throws(()=>timetableFiles({...revision(),records:{}}));
});

test('a stalled body times out even if the transport ignores abort, with failure cooldown',async t=>{
  const f=fixture(t);
  t.mock.timers.enable({apis:['setTimeout']});
  f.fetch=()=>({status:200,headers:new Headers({'content-type':'application/json'}),text:()=>new Promise(()=>{})});
  const pending=f.refresh();await new Promise(setImmediate);t.mock.timers.tick(12000);await pending;
  const result=f.b.readBusTimetable(id,undefined,f.now);
  assert(result.updateFailed && !result.downloaded && result.status==='available');
  await f.refresh();assert.equal(f.calls.length,1);
  f.now+=3600000;delete f.fetch;f.files=timetableFiles(seed);await f.refresh();
  assert.equal(f.calls.length,2);
  assert(!f.b.readBusTimetable(id,undefined,f.now).updateFailed);
});

test('no startup work, foreground creates one job for all observers, pause and unmount stop requests',async t=>{
  const h=harness();t.after(h.close);
  const b=h.load('bus-timetable');
  const {readFileSync}=require('node:fs');
  const ts=require('typescript');
  const code=ts.transpileModule(readFileSync('src/bus-timetable-runtime.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  let change, reads=0, stops=0, opens=0;
  const AppState={currentState:'active',addEventListener(_,fn){change=fn;return {remove(){change=null;}};}};
  const deps={'react-native':{AppState},'@/bus-timetable':b,'expo-sqlite/kv-store':{SQLiteStorage:class{constructor(){opens++;}}},
    '@/bus-timetable-sync':{createTimetableSync:()=>({refresh:()=>reads++,pause:()=>stops++})}};
  const runtime={};new Function('exports','require',code)(runtime,key=>deps[key]);
  const wait=()=>new Promise(resolve=>setTimeout(resolve,8));
  const stop=runtime.installTimetableUpdates();await wait();assert.equal(opens,0);
  const off=b.observeTimetables(()=>{}),off2=b.observeTimetables(()=>{});
  await wait();assert.equal(reads,1);assert.equal(opens,1);
  AppState.currentState='background';change('background');assert.equal(stops,1);
  AppState.currentState='active';change('active');await wait();assert.equal(reads,2);
  off();off2();change('active');await wait();assert.equal(reads,2);
  stop();assert.equal(change,null);
});
