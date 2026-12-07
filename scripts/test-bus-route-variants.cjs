const assert = require('node:assert/strict');
const { test } = require('node:test');
const { harness } = require('./helpers/bus-variant-harness.cjs');

const targetCard = h => h.names('SelectedStopCard')[0];
const timeline = h => h.names('TimelineRow');
const disclosure = h => h.nodes().find(n => n.type === 'Pressable' &&
  n.props.accessibilityLabel?.startsWith(h.load('i18n').messages['zh-HK'].busDetail.selectVariant));
function rawText(node) {
  if(typeof node === 'string' || typeof node === 'number')return String(node);
  if(Array.isArray(node))return node.map(rawText).join(' ');
  return node?.props ? rawText(node.props.children) : '';
}
const exactKey=(h,id)=>h.load('bus-stops').routeStopKey(h.variant.busDetailChoices(h.routes).find(c=>c.catalogueRoute?.id===id).identity);

for(const locale of ['zh-HK','en']) {
  test(`FB-06D all six A34 options use verified bilingual names, real bounds, stop counts and map identities (${locale})`,async t=>{
    const h=harness(locale);t.after(h.close);
    await h.mount('KMB-LWB:A34:O:2');
    const copy=h.load('i18n').messages[locale].busDetail;
    const sets={outbound:['1','2','3','4'],inbound:['1','2']};
    for(const [bound,types]of Object.entries(sets)) {
      if(bound==='inbound')h.direction(bound);
      for(const type of types) {
        const id='KMB-LWB:A34:'+(bound==='outbound'?'O':'I')+':'+type;
        const button=h.nodes().find(n=>n.type==='Pressable' && n.props.accessibilityLabel?.startsWith(copy.selectVariant));
        button.props.onPress();h.render();
        const options=h.names('RouteOption').filter(n=>n.props.compact);
        assert.deepEqual(options.map(n=>JSON.parse(n.key)[3]).sort(),types);
        const option=options.find(n=>n.key===exactKey(h,id));assert(option);
        assert.doesNotMatch(option.props.label,/服務類型|Service type|peak|平日|常規|特快|weekday/i);
        const descriptions=h.variant.describeBusVariants(h.routes.filter(r=>r.number==='A34' && r.direction===bound),h.evidence,locale,copy);
        assert.equal(option.props.label,descriptions.get(id).label);
        option.props.onPress();h.render();
        const expected={outbound:{'1':33,'2':23,'3':35,'4':25},inbound:{'1':29,'2':31}}[bound][type];
        assert.equal(timeline(h).length,expected);
        const map=h.nodes().find(n=>n.props.accessibilityLabel===h.load('i18n').messages[locale].busMap.open);
        map.props.onPress();
        assert.equal(h.maps.at(-1).params.routeId,id);
        assert.equal(h.names('RouteOption').filter(n=>n.props.compact).length,0);
      }
    }
    const labels=h.variant.describeBusVariants(h.routes.filter(r=>r.number==='A34' && r.direction==='outbound'),h.evidence,locale,copy);
    assert.match(labels.get('KMB-LWB:A34:O:2').label,locale==='en'?/Siu Hong Road/:/兆康路/);
    assert.match(labels.get('KMB-LWB:A34:O:4').label,locale==='en'?/ASIAWORLD EXPO.*Sky City Interchange/:/機場博覽館.*航天城交匯處/);
    assert.doesNotMatch(labels.get('KMB-LWB:A34:O:1').label,/ASIAWORLD|機場博覽館/);
  });
}

test('FB-06D names remain identity-stable with same sequences, reordered inputs and missing evidence',()=>{
  const h=harness();const copy=h.load('i18n').messages['zh-HK'].busDetail;
  const same=h.routes.filter(r=>r.number==='37' && r.direction==='outbound');
  const labels=h.variant.describeBusVariants(same,h.evidence,'zh-HK',copy);
  assert.notEqual(labels.get(same[0].id).label,labels.get(same[1].id).label);
  assert.deepEqual(h.variant.describeBusVariants([...same].reverse(),h.evidence,'zh-HK',copy),new Map([...labels].reverse()));
  assert.equal(h.variant.busDetailChoices(same).length,2);
  const blank=same.map(r=>({...r,origin:{zh:'',en:''},destination:{zh:'',en:''}}));
  const neutral=h.variant.describeBusVariants(blank,undefined,'zh-HK',copy);
  assert.deepEqual([...neutral.values()].map(x=>x.label),['走線 A','走線 B']);
  const nlb={source:'nlb',id:'NLB:99',routeId:'99',number:'99',origin:{zh:'起點',en:'Start'},
    destination:{zh:'終點',en:'End'},routeName:{zh:'官方完整路線名稱',en:'Published full route name'}};
  assert.equal(h.variant.describeBusVariants([nlb],undefined,'zh-HK',copy).get(nlb.id).label,nlb.routeName.zh);
  h.close();
});

test('FB-06D single directions, no type 1, different destinations and one option have valid choices',async t=>{
  const h=harness();t.after(h.close);
  await h.mount('KMB-LWB:10:O:1');
  assert.equal(h.names('RouteOption').length,0);
  assert(!disclosure(h));
  const all=h.variant.busDetailChoices(h.routes.filter(r=>r.number==='A34' && !r.id.endsWith(':1')));
  assert.deepEqual(new Set(all.map(c=>c.identity.serviceType)),new Set(['2','3','4']));
  assert(all.every(c=>c.identity.source==='kmbLwb' && (c.identity.direction==='outbound' || c.identity.serviceType==='2')));
  const mixed=h.routes.filter(r=>r.number==='101' && r.direction==='outbound');
  const names=h.variant.describeBusVariants(mixed,h.evidence,'zh-HK',h.load('i18n').messages['zh-HK'].busDetail);
  assert.match(names.get('KMB-LWB:101:O:2').label,/德輔道中/);
  assert.match(names.get('KMB-LWB:101:O:3').label,/卑路乍街/);
});

test('FB-06D nearby boarding is reparsed on valid switching and favorites follow the exact new visit',async t=>{
  const h=harness();t.after(h.close);
  await h.mount('KMB-LWB:A34:O:1',{stopId:'229128E5EA86F3A2',stopSeq:'11'},false);
  assert.equal(targetCard(h).props.visit.target.serviceType,'1');
  h.selectVariant('KMB-LWB:A34:O:2');
  const target=targetCard(h).props.visit.target;
  assert.equal(target.serviceType,'2');assert.equal(target.stopSeq,1);
  assert.equal(target.stopId,'229128E5EA86F3A2');
  h.selectVariant('KMB-LWB:A34:O:4');
  assert.equal(targetCard(h).props.visit.target.serviceType,'4');
  assert.equal(h.favoriteTargets.at(-1).serviceType,'4');
  h.direction('inbound');
  assert.equal(timeline(h).length,29);
  assert(!targetCard(h));
  const targetKey=h.names('RouteOption').find(n=>n.props.selected).key;
  assert.equal(JSON.parse(targetKey)[2],'inbound');
  assert.equal(JSON.parse(targetKey)[3],'1','A new direction chooses from its own stable members');
});

test('FB-06D missing stations and repeat-stop ambiguity clear old ETA and require explicit choice',async t=>{
  const h=harness();t.after(h.close);
  await h.mount('KMB-LWB:A34:O:3',{stopId:'9C9F817064169CE7',stopSeq:'33'});
  h.selectVariant('KMB-LWB:A34:O:1');
  assert(!targetCard(h));
  assert.match(rawText(h.tree),/重新選擇車站/);
  const stop=timeline(h)[10];stop.props.onPress();h.render();
  assert(targetCard(h));
  assert.doesNotMatch(rawText(h.tree),/重新選擇車站/);
  const {transferBusBoarding}=h.variant;
  const identity={source:'kmbLwb',number:'TEST',direction:'outbound',serviceType:'2'};
  const stops=[{id:'x',seq:1},{id:'y',seq:2},{id:'x',seq:3},{id:'z',seq:4}];
  assert.equal(transferBusBoarding({identity,stops,stop:stops[0]},{...identity,serviceType:'3'},stops),undefined);
  const only=[{id:'x',seq:1},{id:'y',seq:2}];
  assert.equal(transferBusBoarding({identity,stops:only,stop:only[0]},identity,stops),undefined);
});

test('FB-06D delayed old sequence cannot supply a new heading, map, selected stop or ETA',async t=>{
  const h=harness('en',true);t.after(h.close);
  await h.mount('KMB-LWB:A34:O:2',{stopId:'229128E5EA86F3A2',stopSeq:'1'});
  assert.equal(timeline(h).length,0);
  h.selectVariant('KMB-LWB:A34:O:4');
  await h.flush();
  const old=exactKey(h,'KMB-LWB:A34:O:2'), next=exactKey(h,'KMB-LWB:A34:O:4');
  h.pendingSequences.get(old).resolve({stops:h.evidence.get(old).stops,fetchedAt:Date.now()});
  await h.flush();
  assert.equal(timeline(h).length,0);
  assert(!h.nodes().some(n=>n.props.accessibilityLabel===h.load('i18n').messages.en.busMap.open));
  assert(!targetCard(h));
  assert.equal(h.requests.length,0);
  h.pendingSequences.get(next).resolve({stops:h.evidence.get(next).stops.map(({name,...stop})=>stop),fetchedAt:Date.now()});
  await h.flush();
  assert.equal(timeline(h).length,25);
  assert(h.nodes().some(n=>n.props.accessibilityLabel?.startsWith('Select route variant') &&
    /Via ASIAWORLD EXPO, Sky City Interchange/.test(n.props.accessibilityLabel)),
  'Fresh KMB sequences without names retain verified names by exact stop ID');
  assert(!targetCard(h),'Old unresolved boarding cannot be guessed after a switch');
  assert.equal(h.sequenceReads.length,2,'Only selected variants load sequences');
});

test('FB-06D old ETA is aborted on rapid switches and a late response cannot replace the new visit',async t=>{
  const h=harness('en');t.after(h.close);
  await h.mount('KMB-LWB:A34:O:2',{stopId:'229128E5EA86F3A2',stopSeq:'1'});
  await h.advance(350);
  const old=h.requests[0];assert(old && old.url.endsWith('/A34/2'));
  h.selectVariant('KMB-LWB:A34:O:4');
  assert(old.signal.aborted);
  await h.advance(350);
  const fresh=h.requests.at(-1);assert(fresh.url.endsWith('/A34/4'));
  const payload=(type,eta)=>({data:[{co:'LWB',route:'A34',dir:'O',service_type:type,seq:1,eta_seq:1,
    eta:new Date(Date.now()+eta*60000).toISOString(),data_timestamp:new Date().toISOString()}]});
  old.resolve(payload(2,1));await h.flush();
  assert.equal(targetCard(h).props.visit.target.serviceType,'4');
  assert(!rawText(h.tree).includes('About 1 min'));
  fresh.resolve(payload(4,7));await h.flush();
  assert.equal(targetCard(h).props.visit.target.serviceType,'4');
  assert(rawText(h.tree).includes('7'));
  h.selectVariant('KMB-LWB:A34:O:1');
  h.selectVariant('KMB-LWB:A34:O:3');
  assert.equal(targetCard(h).props.visit.target.serviceType,'3');
  assert.equal(targetCard(h).props.visit.target.stopSeq,11);
  assert.equal(h.requests.length,2,'The delay avoids requesting intermediate rapid selections');
});

test('FB-06D exact history, selected nearby return and each original A34 identity survive entry',async t=>{
  for(const id of ['KMB-LWB:A34:O:1','KMB-LWB:A34:O:2','KMB-LWB:A34:O:3','KMB-LWB:A34:O:4','KMB-LWB:A34:I:1','KMB-LWB:A34:I:2']) {
    const h=harness();t.after(h.close);
    await h.mount(id);
    const expected=h.evidence.get(exactKey(h,id));
    assert.equal(timeline(h).length,expected.stops.length);
    const map=h.nodes().find(n=>n.props.accessibilityLabel===h.load('i18n').messages['zh-HK'].busMap.open);
    map.props.onPress();assert.equal(h.maps.at(-1).params.routeId,id);
  }
});

test('FB-06D a direction without type 1 remains usable, and CTB/NLB never gain a service type', async t=>{
  const h=harness();t.after(h.close);
  await h.mount('KMB-LWB:A34:O:4');
  h.props.family={...h.props.family,routes:h.props.family.routes.filter(r=>r.serviceType!=='1')};
  h.render();
  h.direction('inbound');
  assert.equal(timeline(h).length,31);
  assert(!disclosure(h),'Only I/2 exists after filtering out type 1');
  const selected=h.names('RouteOption').find(n=>n.props.selected);
  assert.equal(JSON.parse(selected.key)[3],'2');

  const ctb=h.load('bus-routes').parseBusCatalogue('citybus',{data:[{co:'CTB',route:'12A',orig_tc:'起點',dest_tc:'終點'}]});
  const choices=h.variant.busDetailChoices(ctb);
  assert.deepEqual(choices.map(c=>c.identity.direction),['outbound','inbound']);
  assert(choices.every(c=>c.identity.serviceType===undefined),'Directions still require verified CTB stop lists in the page');
  const nlb=h.load('bus-routes').parseBusCatalogue('nlb',{routes:[
    {routeId:9,routeNo:'4',routeName_c:'梅窩碼頭 > 塘福'}, {routeId:12,routeNo:'4',routeName_c:'梅窩碼頭 > 塘福 (至水口)'},
  ]});
  assert.deepEqual(new Set(h.variant.busDetailChoices(nlb).map(c=>c.identity.routeId)),new Set(['9','12']));
  assert(h.variant.busDetailChoices(nlb).every(c=>c.identity.serviceType===undefined));
});
