const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./helpers/bus-variant-harness.cjs');

function setup(t) {
  const h = harness();
  t.after(h.close);
  const { stopVisitKey } = h.load('bus-stops');
  const { useStationEta } = h.load('nearby-stop-eta-hooks');
  const { useBusEta } = h.load('bus-eta-hooks');
  const routes = ['A34','258P','261P','960P','NA37'].map(number => {
    const target = { source:'kmbLwb', number, direction:'inbound', serviceType:'1', stopId:'3E20F9BD4AB8067F', stopSeq:26 };
    return {target, id:stopVisitKey(target,{id:target.stopId,seq:26})};
  });
  function payload(age, list=routes) {
    return { generated_timestamp:new Date(h.now()).toISOString(),data:list.map(({target})=>({
      co:'KMB',route:target.number,dir:'I',service_type:1,seq:26,eta_seq:1,
      eta:new Date(h.now()+300000).toISOString(),data_timestamp:new Date(h.now()-age).toISOString(),
    })) };
  }
  const show = (...indexes)=>h.tree.setVisible(indexes.map(i=>routes[i].id));
  const record = i=>h.tree.records[routes[i].id];
  const empty=[];
  let inDetail=false;
  h.mountHook(()=>{
    const nearby=useStationEta(inDetail?empty:routes,'zh-HK',true);
    useBusEta(routes[0].target,'zh-HK',inDetail);
    return nearby;
  });
  return {h,show,record,routes,payload,detail(value){inDetail=value;h.render();}};
}

test('stale KMB batch retries only visible visits, with two slots and no stale retry loop',async t=>{
  const {h,show,record,payload}=setup(t);
  show(0,1,2);
  assert.equal(h.requests.length,1);
  assert.match(h.requests[0].url,/stop-eta/);
  h.requests[0].resolve(payload(130000));await h.flush();
  assert.equal(h.requests.length,3);
  assert.equal(h.tree.refreshing.size,2);
  assert.match(h.requests[1].url,/\/eta\/3E20F9BD4AB8067F\/A34\/1$/);
  show(0,1,3);
  h.requests[1].resolve(payload(0));await h.flush();
  assert.match(h.requests[3].url,/960P\/1$/);
  h.requests[2].resolve(payload(150000));h.requests[3].resolve(payload(0));await h.flush();
  assert.equal(h.tree.refreshing.size,0);
  assert.equal(record(0).snapshot.generatedAt,h.now());
  assert.equal(record(3).snapshot.generatedAt,h.now());
  assert.equal(h.load('bus-eta').validEtaPredictions(record(1).snapshot,h.now()).length,0);
  for(let i=0;i<10;i++) show(0,1,3);
  assert.equal(h.requests.length,4);
  show(4);assert.match(h.requests[4].url,/NA37\/1$/);
});

test('fresh stop result stays batched and its official generation time controls expiry',async t=>{
  const {h,show,payload}=setup(t);
  show(0);
  h.requests[0].resolve(payload(100000));await h.flush();
  await h.advance(19999);show(0,1,2);
  assert.equal(h.requests.length,1);
  await h.advance(1);show(0,1,2);
  assert.equal(h.requests.length,2);
  assert.match(h.requests[1].url,/stop-eta/);
});

test('detail handoff survives return, does not leak across visits or extend freshness',async t=>{
  const {h,show,payload,record,detail}=setup(t);
  show(0);h.requests[0].resolve(payload(130000));await h.flush();
  h.requests[1].resolve(payload(130000));await h.flush();
  await h.advance(1000);
  detail(true);
  h.requests.at(-1).resolve(payload(0));await h.flush();
  detail(false);await h.flush();
  assert.equal(record(0).snapshot.generatedAt,h.now());
  assert.notEqual(record(1).snapshot.generatedAt,h.now());
  assert.equal(h.load('bus-eta-hooks').recentBusDetail('en',h.now()),undefined);
  assert.equal(h.load('bus-eta-hooks').recentBusDetail('zh-HK',h.now()+60000),undefined);
  assert.equal(h.requests.length,3);
});
