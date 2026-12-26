const assert=require('node:assert/strict');
const {test}=require('node:test');
const {harness}=require('./helpers/bus-variant-harness.cjs');
const fixture=require('./fixtures/fb07-bus-evidence.json');
const mapping=require('../assets/data/bus-service-mapping.json');
const raw=fixture.responses;
function setup(locale='zh-HK') {
  const h=harness(locale);
  const parse=h.load('bus-routes').parseBusCatalogue;
  h.routes.push(...parse('kmbLwb',fixture.kmbCatalogue),...parse('citybus',fixture.ctbCatalogue));
  return h;
}
const text=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(' '):node?.props?text(node.props.children):'';
const target={source:'kmbLwb',number:'606',direction:'outbound',serviceType:'1',stopId:'360587444784CEAB',stopSeq:1};
const city={source:'citybus',number:'14',direction:'inbound',stopId:'001303',stopSeq:30};

test('FB-07 606 uses reviewed opposite operator bounds, two display groups and all precise services',t=>{
  const h=setup();t.after(h.close);
  const {indexBusRouteGroups,searchGroupedBusRoutes}=h.load('bus-route-groups');
  const list=h.routes.filter(r=>r.number==='606');
  const matches=searchGroupedBusRoutes(list,'606',indexBusRouteGroups(list));
  assert.equal(matches.length,2);
  assert(matches.every(r=>r.group.joint));
  const outbound=matches.find(r=>r.route.direction==='outbound');
  assert.deepEqual(outbound.group.members.map(r=>r.id).sort(),['CTB:606','KMB-LWB:606:O:1','KMB-LWB:606:O:4']);
  assert.equal(outbound.group.members.find(r=>r.source==='citybus').display.direction,'inbound');
  const inbound=matches.find(r=>r.route.direction==='inbound');
  assert.equal(inbound.group.members.find(r=>r.source==='citybus').display.direction,'outbound');
  const unresolved=list.map(r=>r.source==='kmbLwb'?{...r,origin:{zh:'Changed origin',en:'Changed origin'}}:r);
  assert(searchGroupedBusRoutes(unresolved,'606',indexBusRouteGroups(unresolved)).length>2,'Changed evidence never silently joins');
  assert.equal(mapping.jointNumbers.length,90);
  assert.equal(mapping.joint.filter(r=>r.number==='606').length,2);
});

test('FB-07 verified Citybus directions keep raw IDs, one-way 12A and unrelated route 14 separate',t=>{
  const h=setup();t.after(h.close);
  const m=h.load('bus-service-mapping');
  const {indexBusRouteGroups,searchGroupedBusRoutes,busSearchRouteLabels}=h.load('bus-route-groups');
  const routes=h.routes.filter(r=>r.number==='14');
  const results=searchGroupedBusRoutes(routes,'14',indexBusRouteGroups(routes));
  assert.equal(results.length,4);
  assert(results.every(r=>!r.group.joint));
  const ctb=results.filter(r=>r.route.source==='citybus');assert.equal(ctb.length,2);
  assert(ctb.every(r=>r.route.id==='CTB:14' && r.route.serviceType===undefined));
  const incoming=ctb.find(r=>r.route.display.direction==='inbound');
  assert.match(busSearchRouteLabels(incoming.route,incoming.group,'zh-HK',n=>'往'+n).heading,/西灣河.*嘉亨灣/);
  assert.match(ctb.find(r=>r!==incoming).route.display.destination.zh,/赤柱炮台.*馬坑/);
  const href=h.load('global-search-navigation').searchResultDestination({kind:'bus_route',...incoming}).href;
  assert.deepEqual(href.params,{routeId:'CTB:14',direction:'inbound'});
  const row=mapping.citybus.find(r=>r.number==='12A');
  const one=h.load('bus-routes').parseBusCatalogue('citybus',{data:[{route:'12A',co:'CTB',orig_tc:row.catalogue[0],orig_en:row.catalogue[1],dest_tc:row.catalogue[2],dest_en:row.catalogue[3]}]});
  assert.equal(m.busSearchRoutes(one).length,1);
  assert.equal(h.variant.busDetailChoices(one).length,1);
  const unknown={...one[0],number:'UNTESTED',id:'CTB:UNTESTED'};
  assert.equal(m.busSearchRoutes([unknown])[0].display,undefined);
});

test('FB-07 real Citybus 14 response proves union seq 30 versus ETA seq 23 without losing three forecasts',t=>{
  const h=setup();t.after(h.close);
  const {parseEta,validEtaPredictions}=h.load('bus-eta');
  const stops=h.load('bus-stops').parseRouteStops(city,raw['ctb-14-inbound-stops']);
  assert.equal(stops.find(s=>s.id===city.stopId).seq,30);
  const response=raw['ctb-14-I-nearend-eta'];
  assert(response.data.every(r=>r.seq===23 && r.dir==='I' && r.stop===city.stopId));
  const now=Date.parse('2026-12-07T20:03:00+08:00');
  const parsed=parseEta(city,response,now);
  assert.equal(validEtaPredictions(parsed,now).length,3);
  assert.equal(parsed.target.stopSeq,30,'The original visit identity is retained');
  assert.equal(parseEta({...city,direction:'outbound'},response,now).entries.length,0);
  assert.equal(parseEta({...city,stopId:'001313'},response,now).entries.length,0);
  h.load('bus-service-mapping').rememberBusSequence(city,[{id:city.stopId,seq:30},{id:city.stopId,seq:50}]);
  assert.equal(parseEta(city,response,now).entries.length,0,'Repeated visits keep strict seq matching');
  const retained=parseEta(target,raw['kmb-606-O-1-first-eta'],Date.parse('2026-12-07T20:03:45+08:00'));
  assert.equal(retained.match,'matched');
  assert.equal(validEtaPredictions(retained,retained.receivedAt).length,0,'Official null ETA remains unavailable');
  const {mergeJointEta,describeEta}=h.load('bus-eta');
  const emptyJoint=mergeJointEta(target,[{target,snapshot:retained}],retained.receivedAt);
  assert.equal(describeEta(emptyJoint,undefined,retained.receivedAt,false,'zh-HK',h.load('i18n').messages['zh-HK'].busEta).status,
    h.load('i18n').messages['zh-HK'].busEta.empty,'App-added operator labels are not fabricated provider notices');
});

test('FB-07 Citybus detail restores the explicit search bound, endpoints and union stop list',async t=>{
  const h=setup();t.after(h.close);
  const {routeStopKey,parseRouteStops}=h.load('bus-stops');
  for(const direction of ['outbound','inbound']) {
    const id={...city,direction};
    const stops=parseRouteStops(id,raw['ctb-14-'+direction+'-stops']);
    h.sequences[routeStopKey(id)]={loading:false,snapshot:{stops,fetchedAt:Date.now()}};
  }
  await h.mount('CTB:14',{direction:'inbound'});
  assert.equal(h.names('TimelineRow').length,32);
  assert.match(text(h.tree),/西灣河.*嘉亨灣/);
  assert(h.names('RouteOption').find(r=>JSON.parse(r.key)[2]==='inbound').props.selected);
  const map=h.nodes().find(n=>n.props.accessibilityLabel===h.load('i18n').messages['zh-HK'].busMap.open);
  map.props.onPress();
  assert.equal(h.maps.at(-1).params.direction,'inbound');
  assert.equal(h.maps.at(-1).params.routeId,'CTB:14');
});

function synthetic(target,minutes,now,sequence=1) {
  // Explicit synthetic response for a service period absent from the retained live 606 samples.
  return {generated_timestamp:new Date(now).toISOString(),data:[{co:target.source==='citybus'?'CTB':'KMB',route:target.number,
    dir:target.direction==='outbound'?'O':'I',stop:target.stopId,seq:target.stopSeq,service_type:Number(target.serviceType),
    eta_seq:sequence,eta:new Date(now+minutes*60000).toISOString(),data_timestamp:new Date(now).toISOString(),
    dest_tc:'小西灣(藍灣半島)',dest_en:'Siu Sai Wan (Island Resort)'}]};
}

test('FB-07 reviewed joint ETA queries real partner stop/bound, sorts and keeps equal-minute departures',async t=>{
  const h=setup();t.after(h.close);
  const m=h.load('bus-service-mapping'),eta=h.load('bus-eta');
  const targets=m.jointEtaTargets(target);
  assert.equal(targets.length,2);assert.equal(targets[1].stopId,'001651');assert.equal(targets[1].direction,'inbound');
  const now=Date.now(),controller=new AbortController();
  const pending=eta.fetchEta(target,eta.etaUrl(target,'en'),controller.signal);
  assert.equal(h.requests.length,2);
  h.requests[0].resolve(synthetic(target,5,now));h.requests[1].resolve(synthetic(targets[1],5,now));
  const snapshot=await pending;
  const entries=eta.validEtaPredictions(snapshot,now);
  assert.equal(entries.length,2,'Equal minutes never prove same departure across operators');
  assert.deepEqual(new Set(entries.map(e=>e.operator)),new Set(['kmbLwb','citybus']));
  assert(entries.every(e=>e.serviceTarget.stopId===targets.find(x=>x.source===e.operator).stopId));
  assert.match(eta.etaEntryNotes(entries[1],'zh-HK',h.load('i18n').messages['zh-HK'].busEta),/城巴/);
  const wrong=synthetic(targets[1],1,now);wrong.data[0].dest_tc='其他目的地';wrong.data[0].dest_en='Other destination';
  const filtered=eta.mergeJointEta(target,[{target,snapshot:eta.parseEta(target,synthetic(target,8,now),now)},
    {target:targets[1],snapshot:eta.parseEta(targets[1],wrong,now)}],now);
  assert.equal(filtered.entries.length,1,'A different actual destination never enters the joint predictions');
  const unreviewed={...target,stopId:'FFFFFFFFFFFFFFFF',stopSeq:10};
  assert.equal(m.jointEtaTargets(unreviewed).length,1);
  assert.equal(m.jointEtaTargets({...target,number:'14'}).length,1);
  assert.equal(m.jointEtaTargets({...target,stopId:'3F06E3B155C6A4BF',stopSeq:45}).length,1,'Alighting terminal is not a shared boarding visit');
});

test('FB-07 a failed operator cannot suppress the other real joint prediction, and both fail honestly',async t=>{
  const h=setup('en');t.after(h.close);
  const eta=h.load('bus-eta'),targets=h.load('bus-service-mapping').jointEtaTargets(target);
  const now=Date.now();const pending=eta.fetchEta(target,eta.etaUrl(target,'en'),new AbortController().signal);
  h.requests[0].reject(new Error('Provider unavailable'));h.requests[1].resolve(synthetic(targets[1],4,now));
  const snapshot=await pending;
  assert.equal(eta.validEtaPredictions(snapshot,now).length,1);
  assert.equal(snapshot.entries[0].operator,'citybus');
  assert.match(eta.describeEta(snapshot,undefined,now,false,'en',h.load('i18n').messages.en.busEta).errorText,/could not be updated/);
  const failed=eta.fetchEta(target,eta.etaUrl(target,'en'),new AbortController().signal);
  h.requests[2].reject(new Error('Failed'));h.requests[3].reject(new Error('Failed'));
  await assert.rejects(failed);
  const limited=eta.fetchEta(target,eta.etaUrl(target,'en'),new AbortController().signal);
  h.requests[4].resolve(synthetic(target,6,now));h.requests[5].reject(new (h.load('bus-data').BusFeedError)('http',429));
  await limited;
  const retry=eta.fetchEta(target,eta.etaUrl(target,'en'),new AbortController().signal);
  assert.equal(h.requests.length,7,'The limited partner is not retried during its one-minute backoff');
  h.requests[6].resolve(synthetic(target,7,now));
  assert.equal((await retry).entries.length,1);
});

test('FB-07 switching a joint service aborts both operators and ignores both late responses',async t=>{
  const h=setup('en');t.after(h.close);
  await h.mount('KMB-LWB:606:O:1',{stopId:target.stopId,stopSeq:'1'});
  await h.advance(350);
  assert.equal(h.requests.length,2);
  const old=h.requests.slice();
  h.selectVariant('KMB-LWB:606:O:4');
  assert(old.every(request=>request.signal.aborted));
  await h.advance(350);
  assert.equal(h.requests.length,4);
  const now=Date.now(),partner=h.load('bus-service-mapping').jointEtaTargets(target)[1];
  old[0].resolve(synthetic(target,1,now));old[1].resolve(synthetic(partner,1,now));await h.flush();
  assert(!text(h.tree).includes('About 1 min'));
  const next={...target,serviceType:'4'};
  h.requests[2].resolve(synthetic(next,8,now));h.requests[3].resolve(synthetic(partner,4,now));await h.flush();
  assert.equal(h.names('SelectedStopCard')[0].props.visit.target.serviceType,'4');
  assert.match(text(h.tree),/Citybus/);
});

test('FB-07 nearby groups share only reviewed TD boarding pairs, preserve exact identities and scoped network jobs',async t=>{
  const h=setup();t.after(h.close);
  const stops=h.load('bus-stops'),m=h.load('bus-service-mapping');
  const partner=m.jointEtaTargets(target)[1];
  const row=t=>({id:stops.stopVisitKey(t,{id:t.stopId,seq:t.stopSeq}),target:t,destination:{zh:'小西灣(藍灣半島)',en:'Siu Sai Wan (Island Resort)'},repeatedVisit:false,terminalVisit:false});
  const groups=h.load('nearby-bus-groups').groupStationRoutes([row(target),row(partner)]);
  assert.equal(groups.length,1);assert.equal(groups[0].members.length,2);
  assert.equal(h.load('nearby-bus-groups').groupStationRoutes([row(target),row({...partner,stopSeq:2})]).length,2);
  const station=h.load('nearby-stop-routes');
  const job=station.stationEtaJobs([row(target)],'en')[0];
  const pending=station.fetchStationEta(job,new AbortController().signal,new Set([row(target).id]));
  assert.equal(h.requests.length,2);
  h.requests[0].reject(new Error('KMB failed'));h.requests[1].resolve(synthetic(partner,3,Date.now()));
  const records=await pending;assert.equal(records[row(target).id].snapshot.entries[0].operator,'citybus');
  const hidden=station.fetchStationEta(job,new AbortController().signal,new Set());
  assert.equal(h.requests.length,3,'Hidden joint routes do not trigger partner prefetch');
  h.requests[2].resolve(synthetic(target,3,Date.now()));await hidden;
});

test('FB-07 exact, prefix, contains route ranking is shared across sources before clipping',t=>{
  const h=setup();t.after(h.close);
  const {searchTransport}=h.load('global-search');
  const feeds={};for(const source of ['kmbLwb','citybus'])feeds[source]={routes:h.routes.filter(r=>r.source===source),fetchedAt:Date.now(),persisted:true};
  const catalogue={feeds,loading:false,failed:{}};
  for(const scope of ['preview','category']) {
    const results=searchTransport('14',{busCatalogue:catalogue,scope}).routes.results;
    const exact=results.filter(r=>r.kind==='bus_route'&&r.route.number==='14');
    assert.equal(exact.length,4);
    assert(results.slice(0,4).every(r=>r.kind==='bus_route'&&r.route.number==='14'));
    assert(results.some(r=>r.kind==='light_rail_route'&&r.entry.id==='614'));
    const joint=searchTransport('606',{busCatalogue:catalogue,scope}).routes.results;
    assert.equal(joint.filter(r=>r.kind==='bus_route'&&r.route.number==='606').length,2);
    assert(joint.slice(0,2).every(r=>r.route.number==='606'));
    const next=joint.findIndex(r=>r.kind==='bus_route'&&r.route.number!=='606');assert(next===-1||next>=2);
  }
});

test('1.6 TD crosswalk round trips all boarding pairs, directions, service types and sequence numbers', async t=>{
  const h=setup();t.after(h.close);
  const m=h.load('bus-service-mapping'), {routeStopKey}=h.load('bus-stops');
  const evidence=await h.variant.readBusVariantEvidence();
  const dir=b=>b==='O'?'outbound':'inbound';
  const numbers=new Set(mapping.joint.map(r=>r.number));
  assert.deepEqual(mapping.jointNumbers.filter(n=>!numbers.has(n)),['110']);
  assert.deepEqual(mapping.provenance.crosswalk.unmatchedDirections,[['110','I'],['110','O'],['307P','O'],['980X','I']]);
  const unique=new Set();
  let count=0;
  for(const r of mapping.joint){
    const cr=mapping.citybus.find(x=>x.number===r.number && x.bound===r.citybusBound);
    const [orig_tc,orig_en,dest_tc,dest_en]=cr.catalogue;
    const parse=h.load('bus-routes').parseBusCatalogue;
    const routes=[...parse('citybus',{data:[{co:'CTB',route:r.number,orig_tc,orig_en,dest_tc,dest_en}]}),
      ...parse('kmbLwb',{data:r.catalogue.map(([service_type,orig_tc,orig_en,dest_tc,dest_en])=>({
        route:r.number,bound:r.kmbBound,service_type,orig_tc,orig_en,dest_tc,dest_en}))})];
    const groups=h.load('bus-route-groups').indexBusRouteGroups(routes);
    const group=groups.get('CTB:'+r.number+':'+dir(cr.bound));
    assert.equal(group.members.length,r.catalogue.length+1);
    for(const route of routes.slice(1)) assert.equal(groups.get(route.id),group);
    for(const v of r.stops){
      const city={source:'citybus',number:r.number,direction:dir(r.citybusBound),stopId:v.citybus[0],stopSeq:v.citybus[1]};
      if(v.terminal){assert.equal(m.jointEtaTargets(city).length,1);continue;}
      const key=m.jointBoardingKey(city);
      assert.ok(key && !unique.has(key));unique.add(key);
      const targets=m.jointEtaTargets(city);
      assert.equal(targets.length,v.kmb.length+1);
      for(const target of targets){
        const stops=evidence.get(routeStopKey(target)).stops;
        assert.deepEqual(stops.filter(s=>s.id===target.stopId).map(s=>s.seq),[target.stopSeq]);
        assert.notEqual(target.stopSeq,stops.at(-1).seq);
        assert.equal(m.jointBoardingKey(target),key);
        assert.equal(m.jointEtaTargets({...target,stopSeq:target.stopSeq+1}).length,1);
        if(target.source==='kmbLwb'){
          assert.deepEqual(m.jointEtaTargets(target),[target,city]);
          assert.ok(v.kmb.some(([st,id,seq])=>target.serviceType===st&&target.stopId===id&&target.stopSeq===seq));
          count++;
        }
      }
    }
  }
  assert.equal(count,3967);
  assert.equal(unique.size,3431);
  assert.equal(h.requests.length,0);
});

test('1.6 opposite/same bounds, short runs, cyclic LWB and changed partner sequences stay isolated',t=>{
  const h=setup();t.after(h.close);
  const m=h.load('bus-service-mapping');
  const first={source:'kmbLwb',number:'101',direction:'outbound',stopId:'163F0E101B13D8AD',stopSeq:1,serviceType:'1'};
  const c=m.jointEtaTargets(first)[1];
  assert.deepEqual(c,{source:'citybus',number:'101',direction:'inbound',stopId:'002977',stopSeq:1});
  assert.equal(m.jointEtaTargets({...first,serviceType:'2'}).length,1);
  assert.equal(m.jointEtaTargets({...c,number:'110'}).length,1);
  assert.equal(m.jointEtaTargets({...c,number:'111P',direction:'outbound',stopId:'003291',stopSeq:3})[1].direction,'outbound');
  const lwb={...c,number:'R8',direction:'outbound',stopId:'001854',stopSeq:3};
  assert.deepEqual(m.jointEtaTargets(lwb).slice(1).map(x=>x.stopSeq),[2,3]);
  assert.equal(m.jointEtaTargets({...lwb,stopSeq:4}).length,1);
  const copy=h.load('i18n').messages;
  assert.equal(copy['zh-HK'].bus[m.jointOperatorKey('S1')],'龍運／城巴聯營');
  assert.match(copy.en.bus[m.jointOperatorKey('R8')],/Long Win/);
  assert.match(copy.en.bus[m.jointOperatorKey('101')],/KMB/);
  m.rememberBusSequence(c,[{id:'999999',seq:1}]);
  assert.deepEqual(m.jointEtaTargets(first),[first]);
  assert.equal(m.jointBoardingKey(first),undefined);
  assert.deepEqual(m.jointEtaTargets(c),[c]);
});

test('1.6 retained CTB and KMB/LWB payloads keep real loop predictions, notes and reject the opposite terminal',t=>{
  const h=setup();t.after(h.close);
  const samples=require('./fixtures/joint-eta-20261226.json');
  const eta=h.load('bus-eta'), m=h.load('bus-service-mapping');
  const copy=h.load('i18n').messages['zh-HK'].busEta;
  const incoming={source:'citybus',number:'106',direction:'inbound',stopId:'002980',stopSeq:1};
  assert.equal(eta.parseEta(incoming,samples['eta-106-c']).entries.length,0);
  const [,k]=m.jointEtaTargets(incoming);
  assert.deepEqual(eta.parseEta(k,samples['eta-106-k']).entries.map(e=>e.arrivalAt),
    [Date.parse('2026-12-26T22:20:00+08:00')], 'Reject the two inbound terminal rows in the same response');
  assert.equal(eta.parseEta({...incoming,stopId:'001450',stopSeq:2},samples['eta-106-second-c']).entries.length,0);
  for(const [number,stopId] of [['S1','003588'],['R8','001854']]){
    const target={source:'citybus',number,direction:'outbound',stopId,stopSeq:3};
    const response=samples['eta-'+number+'-c'],now=Date.parse(response.generated_timestamp);
    const targets=m.jointEtaTargets(target);
    const snapshots=targets.map(member=>{
      const data=member===target?response:samples['eta-'+number+'-k'];
      return data?{target:member,snapshot:eta.parseEta(member,data,now)}:{target:member,error:new Error('No sample')};
    });
    const merged=eta.mergeJointEta(target,snapshots,now);
    const arrivals=eta.validEtaPredictions(merged,now);
    assert.equal(arrivals.filter(e=>e.operator==='citybus').length,number==='S1'?2:1);
    assert.ok(merged.entries.some(e=>e.remark?.zh==='龍運時段' && e.arrivalAt===undefined));
    assert.deepEqual(arrivals.map(e=>e.arrivalAt),arrivals.map(e=>e.arrivalAt).sort((a,b)=>a-b));
    if(number==='S1'){
      const actual=arrivals.find(e=>e.operator==='kmbLwb');
      assert.equal(actual.company,'KMB');
      assert.equal(eta.etaOperatorName(actual,copy),'龍運');
    }
  }
});
