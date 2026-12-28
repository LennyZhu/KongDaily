const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, normal, at, text } = require('./helpers/home-transit-harness.cjs');

for (const locale of ['zh-HK','en']) {
  test('Nearby rail uses the boarding station and keeps platforms and routes separate '+locale, () => {
    const h = harness(locale);
    normal(h);
    const { RailwayDepartures } = h.load('components/nearby-departures');
    const show = (entry,id) => text(h.expand(RailwayDepartures({ row: {entry,boarding:{id}} })));
    const mtr = show({kind:'mtr-line',id:'TML'},'TIS');
    assert.match(mtr,/4 .*5 /);
    assert.deepEqual(h.calls.at(-1),['mtr','TML','TIS',true]);
    h.state.lightRail = h.rail('430',[{platform_id:3,route_list:[
      h.train('友愛',2,{route_no:'705'}), h.train('友愛',7,{train_length:2})
    ]}]);
    const rail = show({kind:'light-rail-route',id:'751'},'430');
    assert.match(rail,/7 /);
    assert.doesNotMatch(rail,/2 (分鐘|min)/);
    assert.deepEqual(h.calls.at(-1),['light_rail','430',true]);
    assert.match(show({kind:'light-rail-stop',routes:['751','705']},'430'),/705.*2 .*751.*7 /);
  });

  test('Minibus uses exact visit and tram excludes earlier departures to another terminus '+locale, () => {
    const h = harness(locale);
    const { MinibusDeparture } = h.load('components/nearby-departures');
    h.state.gmb = h.read(h.state.gmb.payload.eta);
    assert.match(text(h.expand(MinibusDeparture({ visit:h.gmb }))),/3 /);
    assert.deepEqual(h.calls.at(-1),['gmb','2009246:2:1:101',true]);
    const { TramDeparture } = h.load('components/nearby-tram-departure');
    const rows = h.load('nearby-tram').nearbyTramRows({latitude:22.282,longitude:114.158},1500,'routes');
    const { choice } = rows.find(r=>r.choice.direction.visits.at(-1).stop.localizedStopNames['zh-HK']==='堅尼地城總站');
    h.state.tram.entries = ['SKT','KTT'].map((destinationCode,i)=>({status:'live',destinationCode,minutes:2+i,arrivalAt:at+(2+i)*60000}));
    const result = text(h.expand(TramDeparture({choice})));
    assert.match(result,/堅尼地城.*3 |Kennedy Town.*3 /);
    assert.doesNotMatch(result,/2 /);
    assert.equal(h.calls.at(-1)[1].stopId,choice.visit.stopId);
  });

  test('Pier previews distinguish timed sailings from headways and respect expiry '+locale, () => {
    const h = harness(locale);
    const { FerryDeparturePreview } = h.load('components/nearby-ferry-departure');
    const show = direction => text(h.expand(FerryDeparturePreview({direction})));
    assert.match(show({operatorId:'hkkf',operatorRouteId:'3',directionId:'outbound'}),/13:10.*50 /);
    assert.deepEqual(h.calls[0],['table',3,'outbound',false]);
    const td = id => show(h.load('td-ferries').tdRoutes.find(r=>r.operatorRouteId===id).directions[0]);
    h.state.now = {wall:Date.parse('2026-12-27T11:24:00+08:00')};
    assert.match(td('7005'),/11:30.*6 /);
    assert.match(td('7030'),/6–8/);
    assert.doesNotMatch(td('7030'),/\d\d:\d\d/);
    h.state.now = {wall:Date.parse('2027-12-27T11:24:00+08:00')};
    assert.doesNotMatch(td('7005'),/\d\d:\d\d/);
  });
}

test('East Rail lines sharing UP keep their own destinations while station mode keeps both', () => {
  const { mtrDirectionView } = harness().load('railway-directions');
  const service = { mode:'mtr', lineId:'EAL', stationId:'SHS', directionId:'UP' };
  const view = {kind:'ready',groups:[{direction:'UP',trains:[{destination:'LOW'},{destination:'LMC'}]}]};
  const destinations = pattern => mtrDirectionView(view,service,pattern).groups[0].trains.map(train=>train.destination);
  assert.deepEqual(destinations('UT'),['LOW']);
  assert.deepEqual(destinations('LMC-UT'),['LMC']);
  assert.deepEqual(destinations(),['LOW','LMC']);
});
