'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const modules = new Map();
function load(name) {
  if (modules.has(name)) return modules.get(name).exports;
  const file = path.resolve(__dirname, '../src', name + '.ts');
  const m = { exports: {} }; modules.set(name, m);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  new Function('module','exports','require',code)(m,m.exports,id => {
    if(id==='@/database') return {getDatabase:()=>assert.fail('No SQLite access')};
    if(id==='@/bus-data') return {requestBusJson:()=>assert.fail('No static network')};
    if (id.startsWith('@/')) return load(id.slice(2));
    if (id.endsWith('.json')) return JSON.parse(fs.readFileSync(path.resolve(path.dirname(file),id)));
    return require(id);
  });
  return m.exports;
}
const clientApi = load('tram-eta-client'), mapping = load('tram-eta-mapping'), tram = load('tram-static');
const raw = require('../assets/data/tram-eta-mapping.json');
const { normalizeTramEta } = load('tram-realtime-data');
const west = mapping.tramEtaTargets(99139)[0], east = mapping.tramEtaTargets(99240)[0];
const payload = JSON.parse(fs.readFileSync(path.resolve(__dirname,'fixtures/tram-realtime/2026-12-01/eta-west.json')));
const start = Date.parse('2026-12-01T15:12:20.994Z');
function harness(options = {}) {
  let time = { wall:start,monotonic:0 }, calls = [];
  const client = clientApi.createTramEtaClient({ enabled:true, isAllowed:t=>[west,east].some(x=>x.key===t.key), clock:()=>({...time}), random:()=>0,
    request:(url,init)=>new Promise((resolve,reject)=>calls.push({url,init,resolve,reject})), ...options });
  return { client,calls,clock:()=>({...time}), advance:ms=>{time.wall+=ms;time.monotonic+=ms;}, jump:ms=>{time.wall+=ms;} };
}
const respond = (p=payload,status=200,headers={}) => ({ status, headers:new Headers(headers), text:async()=>JSON.stringify(p) });
const settle = () => new Promise(resolve=>setImmediate(resolve));

test('runtime projection is compact and preserves exactly 108 stops / 397 complete boarding keys', () => {
  assert.equal(raw.bindings.length,108); assert.equal(raw.bindings.flatMap(b=>b.visitKeys).length,397);
  assert.ok(fs.statSync(path.resolve(__dirname,'../assets/data/tram-eta-mapping.json')).size<20_000);
  for (const b of raw.bindings) for (const key of b.visitKeys) {
    const v=tram.getTramVisitsForStop(b.stopId).find(v=>v.key===key);
    assert.equal(mapping.tramEtaVisit(v).key,`hkt:stop:${b.direction}:${b.locCode}`);
  }
  for(const id of [99304,99306]) assert.deepEqual(mapping.tramEtaTargets(id),[]);
  for(const route of tram.listTramRoutes()) for(const d of route.directions) assert.equal(mapping.tramEtaVisit(d.visits.at(-1)),undefined);
  const h=tram.getTramVisitsForStop(99139);assert.ok(h.length>1);assert.equal(mapping.tramEtaVisit(h[0]).key,mapping.tramEtaVisit(h[1]).key);
});
test('runtime validation rejects version drift, duplicates, invalid and drop-off references', () => {
  const repo={version:tram.tramSource.sourceVersion,visits:tram.getTramVisitsForStop,closed:id=>id===99313};
  for(const mutate of [r=>r.staticSourceVersion='new',r=>r.bindings.push(r.bindings[0]),r=>r.bindings[0].visitKeys.push('missing'),
    r=>r.bindings[0].visitKeys.push(tram.getTramVisitsForStop(99304).find(v=>v.pickDrop===1).key),r=>r.bindings[0].stopId=99313]) {
    const r=structuredClone(raw);mutate(r);assert.throws(()=>mapping.createTramEtaIndex(r,repo));
  }
  const v=tram.getTramVisitsForStop(99139)[0]; assert.equal(mapping.tramEtaVisit({...v,stopId:99240}),undefined);
});
test('disabled provider, invalid targets and already-cancelled consumers do not request', async()=>{
  const h=harness({enabled:false});await h.client.read(west);assert.equal(h.calls.length,0);
  const allowed=harness();await allowed.client.read({...west,key:'forged'});assert.equal(allowed.calls.length,0);
  const c=new AbortController();c.abort();assert.equal((await allowed.client.read(west,{signal:c.signal})).result.reason,'cancelled');
});
test('concurrent station/route consumers coalesce; one cancellation leaves the other request intact', async()=>{
  const h=harness(),a=new AbortController(),b=new AbortController();
  const one=h.client.read(west,{signal:a.signal}),two=h.client.read(west,{signal:b.signal});
  assert.equal(h.calls.length,1);assert.match(h.calls[0].url,/76W\/westbound$/);
  assert.equal(h.calls[0].init.credentials,'omit');a.abort();
  assert.equal((await one).result.reason,'cancelled');assert.equal(h.calls[0].init.signal.aborted,false);
  h.calls[0].resolve(respond());assert.equal((await two).result.status,'ready');assert.equal(h.client.diagnostics().cacheSize,1);
});
test('all-consumer cancellation and late response cannot resurrect cache or a newer flight', async()=>{
  const h=harness(),c=new AbortController();const old=h.client.read(west,{signal:c.signal});c.abort();await old;
  assert.equal(h.calls[0].init.signal.aborted,true);const newer=h.client.read(west);
  h.calls[0].resolve(respond());await settle();assert.equal(h.client.diagnostics().cacheSize,0);
  h.calls[1].resolve(respond());assert.equal((await newer).result.status,'ready');
});
test('total timeout covers headers and never-resolving response body; late completion is ignored', async()=>{
  for(const body of [false,true]) {
    const h=harness({timeoutMs:15});const p=h.client.read(west);
    let release;
    if(body) h.calls[0].resolve({status:200,headers:new Headers(),text:()=>new Promise(r=>release=r)});
    assert.equal((await p).result.reason,'timeout');assert.equal(h.calls[0].init.signal.aborted,true);
    if(body) release(JSON.stringify(payload));else h.calls[0].resolve(respond());
    await settle();assert.equal(h.client.diagnostics().cacheSize,0);assert.equal(h.client.diagnostics().pending,0);
  }
});
test('fresh cache, manual spacing, receipt timestamp, monotonic aging and clock discontinuities', async()=>{
  const h=harness(),p=h.client.read(west);h.calls[0].resolve(respond());const r=await p;
  h.advance(19_999);assert.equal((await h.client.read(west)).result.receivedAt,r.result.receivedAt);
  await h.client.read(west,{force:true});assert.equal(h.calls.length,1);
  h.advance(1);const next=h.client.read(west,{force:true});assert.equal(h.calls.length,2);h.calls[1].resolve(respond());await next;
  h.jump(60_000);assert.equal(h.client.peek(west).status,'unreliable');
  const after=h.client.read(west);assert.equal(h.calls.length,3);h.calls[2].resolve(respond());await after;
  const aged=clientApi.currentTramEta(r,{wall:r.clock.wall+90_000,monotonic:r.clock.monotonic+90_000});assert.equal(aged.status,'stale');
});
test('429 seconds/date Retry-After creates global cooling across station keys, then permits recovery', async()=>{
  for(const header of ['120','Tue, 01 Dec 2026 15:14:20 GMT']) {
    const h=harness(),p=h.client.read(west);h.calls[0].resolve(respond(null,429,{'Retry-After':header,'Date':'Tue, 01 Dec 2026 15:12:20 GMT'}));
    assert.equal((await p).result.reason,'rateLimited');
    await h.client.read(east,{force:true});assert.equal(h.calls.length,1);h.advance(119_000);await h.client.read(east);assert.equal(h.calls.length,1);
    h.advance(1001);const r=h.client.read(west);h.calls[1].resolve(respond());await r;
  }
});
test('5xx and network failures back off with no automatic retries; malformed and mismatched JSON fail safely', async()=>{
  const h=harness();let p=h.client.read(west);h.calls[0].reject(new Error('offline'));assert.equal((await p).result.reason,'network');
  await h.client.read(east);assert.equal(h.calls.length,1);h.advance(30_000);
  p=h.client.read(west);h.calls[1].resolve(respond(null,500));assert.equal((await p).result.reason,'HTTP 500');
  h.advance(30_000);await h.client.read(west);assert.equal(h.calls.length,2);h.advance(30_000);
  p=h.client.read(west);h.calls[2].resolve(respond({...payload,data:{...payload.data,etas:[]}}));assert.equal((await p).result.status,'noForecast');
  for(const response of [{status:200,headers:new Headers(),text:async()=>'{bad'},respond({...payload,data:{...payload.data,direction:'eastbound'}}),respond({success:false})]) {
    const x=harness(),r=x.client.read(west);x.calls[0].resolve(response);assert.notEqual((await r).result.status,'ready');assert.equal(x.client.diagnostics().cacheSize,0);
  }
});
test('access restriction halts the provider and cancels all station flights without trying credentials', async()=>{
  const h=harness(),p=h.client.read(west),q=h.client.read(east);h.calls[0].resolve(respond(null,403));
  assert.equal((await p).result.reason,'access');assert.equal((await q).result.reason,'access');await h.client.read(west);
  assert.equal(h.calls.length,2);assert.equal(h.calls[1].init.signal.aborted,true);
});
test('background suspension cancels subscribers and resume does not fetch by itself', async()=>{
  const h=harness(),p=h.client.read(west);h.client.setActive(false);assert.equal((await p).result.reason,'cancelled');
  await h.client.read(east);assert.equal(h.calls.length,1);h.client.setActive(true);assert.equal(h.calls.length,1);
  const r=h.client.read(west);h.calls[1].resolve(respond());await r;
});
test('foreground Home and detail reads share a fresh cache and coalesce once it ages', async () => {
  const h = harness();
  const initial = h.client.read(west);
  h.calls[0].resolve(respond());
  const received = await initial;
  h.client.setActive(false);
  h.advance(19_999);
  h.client.setActive(true);
  assert.equal(await h.client.read(west), received);
  assert.equal(h.calls.length, 1);
  h.advance(1);
  const home = h.client.read(west);
  const detail = h.client.read(west);
  assert.equal(h.calls.length, 2);
  h.calls[1].resolve(respond());
  assert.equal(await home, await detail);
});
test('bounded cache evicts old keys and preserves old data as stale rather than fresh', async()=>{
  const targets=raw.bindings.slice(0,65).map(b=>({key:`hkt:stop:${b.direction}:${b.locCode}`,stopId:b.stopId,locCode:b.locCode,direction:b.direction}));
  const h=harness({isAllowed:()=>true});
  for(const t of targets) {
    const p=h.client.read(t),body=structuredClone(payload);body.data.current_station=t.locCode;body.data.direction=t.direction;
    body.data.etas.forEach(e=>e.route_stations[0]=t.locCode);h.calls.at(-1).resolve(respond(body));await p;
  }
  assert.equal(h.client.diagnostics().cacheSize,64);assert.equal(h.client.peek(targets[0]),undefined);
  h.advance(90_001);assert.equal(h.client.peek(targets.at(-1)).status,'stale');
});
test('empty predictions cache without implying suspension; elapsed arrivals do not stay live', async()=>{
  const h=harness(),p=h.client.read(west);h.calls[0].resolve(respond({...payload,data:{...payload.data,etas:[]}}));
  assert.equal((await p).result.status,'noForecast');
  const result=normalizeTramEta(payload,{locCode:'76W',direction:'westbound',receivedAt:start,now:start});
  const r=clientApi.currentTramEta({result,clock:{wall:start,monotonic:0}},{wall:start+10_000,monotonic:10_000});
  assert.equal(r.entries[0].status,'stale');assert.ok(r.entries[1].minutes>0);
});
test('runtime index can represent multiple reviewed direction bindings without choosing the first',()=>{
  const r={...raw,bindings:[{stopId:1,locCode:'01E',direction:'eastbound',visitKeys:['a']},{stopId:1,locCode:'02W',direction:'westbound',visitKeys:['b']}]};
  const visits=[{key:'a',stopId:1,pickDrop:2},{key:'b',stopId:1,pickDrop:3}];
  const index=mapping.createTramEtaIndex(r,{version:raw.staticSourceVersion,visits:()=>visits,closed:()=>false});
  assert.equal(index.stop(1).length,2);assert.equal(index.visit(visits[0]).direction,'eastbound');assert.equal(index.visit(visits[1]).direction,'westbound');
});

test('ETA3 keeps all ETA1 identities and binds only eleven independently reviewed stops', () => {
  const base = require('../docs/audit-data/PHASE-6A-ETA1-TRAM-CROSSWALK.json');
  const review = require('../docs/audit-data/PHASE-6A-ETA3-TRAM-REVIEW.json');
  const reviewBytes = fs.readFileSync(path.resolve(__dirname, '../docs/audit-data/PHASE-6A-ETA3-TRAM-REVIEW.json'));
  assert.equal(raw.reviewSha256, require('node:crypto').createHash('sha256').update(reviewBytes).digest('hex'));
  assert.equal(raw.operatorSha256, base.operatorSha256);
  assert.equal(review.staticSourceVersion, base.staticSourceVersion);
  const projected = new Map(raw.bindings.map(binding => [binding.stopId, binding]));
  for (const entry of base.entries.filter(entry => entry.status === 'verified')) {
    const binding = projected.get(entry.tdStopId);
    assert.deepEqual(entry.bindings.map(b => b.operatorKey), [`hkt:stop:${binding.direction}:${binding.locCode}`]);
    assert.deepEqual(binding.visitKeys, entry.bindings[0].boardingVisitKeys);
  }
  const covered = raw.bindings.filter(b => !base.entries.some(e => e.tdStopId === b.stopId && e.status === 'verified'));
  assert.deepEqual(covered.map(b => [b.stopId, b.locCode]), [
    [99104, '08W'], [99140, 'WM'], [99150, '98W'], [99201, 'KTT'], [99212, 'WMT'],
    [99225, 'CBT'], [99252, '93E'], [99310, 'SKT'], [99311, '67E'], [99312, 'NPT'], [99313, 'WST'],
  ]);
  for (const row of review.bindings) {
    assert.equal(mapping.tramEtaTargets(row.stopId)[0].key, row.operatorKey);
    for (const visit of tram.getTramVisitsForStop(row.stopId).filter(v => v.pickDrop === 1))
      assert.equal(mapping.tramEtaVisit(visit), undefined);
  }
  const unsupported = base.entries.filter(e => !projected.has(e.tdStopId));
  assert.equal(unsupported.length, 9);
  for (const e of unsupported) assert.deepEqual(mapping.tramEtaTargets(e.tdStopId), []);
});

test('new 08W, WMT and WM bindings share requests only within the same station direction', async () => {
  const requested = [];
  const manifest = require('./fixtures/tram-realtime/2026-12-02/manifest.json');
  const client = clientApi.createTramEtaClient({
    enabled: true, isAllowed: target => mapping.tramEtaTargets(target.stopId).includes(target),
    clock: () => ({wall: Date.parse('2026-12-02T10:21:22Z'), monotonic: 0}),
    request: async url => {
      requested.push(url);
      const [code, direction] = url.split('/').slice(-2);
      const name = `${code}-${direction}.json`;
      assert.equal(url, manifest[name].url);
      return new Response(fs.readFileSync(path.join(__dirname, 'fixtures/tram-realtime/2026-12-02', name)));
    },
  });
  const visits = tram.getTramVisitsForStop(99104);
  const first = mapping.tramEtaVisit(visits[0]);
  const [one, two] = await Promise.all([client.read(first), client.read(mapping.tramEtaVisit(visits[1]))]);
  assert.equal(one, two);
  assert.ok(one.result.entries.some(e => e.status === 'live'));
  assert.equal((await client.read(first)), one);
  const departure = await client.read(mapping.tramEtaTargets(99212)[0]);
  assert.ok(departure.result.entries.every(e => e.status === 'scheduledDeparture' && e.arrivalAt === undefined));
  const through = await client.read(mapping.tramEtaTargets(99140)[0]);
  assert.ok(through.result.entries.some(e => e.status === 'live'));
  assert.equal(requested.length, 3);
});
