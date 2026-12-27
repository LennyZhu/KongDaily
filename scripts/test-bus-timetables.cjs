const assert=require('node:assert/strict');
const {test}=require('node:test');
const {harness}=require('./helpers/mtr-bus-harness.cjs');
const data=require('../assets/data/bus-timetables.json');
const now=Date.parse('2026-12-22T12:00:00+08:00');
function identity(key){const [source,number,direction,variant,lineRef]=JSON.parse(key);return source==='nlb'?{source,number:'B2',routeId:number}:source==='mtrBus'?{source,number,direction,referenceId:variant,lineRef}:source==='citybus'?{source,number,direction}:{source,number,direction,serviceType:variant};}
const kmb=(number,direction='outbound',serviceType='1')=>({source:'kmbLwb',number,direction,serviceType});
test('FB-12 real compact pack covers all supported operators with exact identities and keeps 258P frequency distinct from 261P fixed departures',t=>{
 const h=harness();t.after(h.close);const b=h.load('bus-timetable');
 for(const source of ['kmbLwb','citybus','nlb','mtrBus'])assert(data.coverage.mapped[source]>0,source);
 for(const company of ['KMB','LWB','CTB','NLB','LRTFeeder'])assert(data.coverage.companies[company]>0,company);
 assert(data.coverage.companies['KMB+CTB']>0);
 const p=b.readBusTimetable(kmb('258P'),undefined,now),pBack=b.readBusTimetable(kmb('258P','inbound'),undefined,now);
 assert.equal(p.status,'available');assert.equal(p.record.td[1],'1090');assert.equal(pBack.record.td[1],'8558');
 assert.deepEqual(p.record.days['287'].fixed,[]);assert(p.record.days['287'].frequency.some(([a,z,s])=>s===780));
 const q=b.readBusTimetable(kmb('261P'),undefined,now);assert.deepEqual(q.record.days['31'].fixed,[24000]);assert.deepEqual(q.record.days['287'].fixed,[25200,26400]);
 assert.equal(b.readBusTimetable(kmb('261P','inbound'),undefined,now).status,'missing');
 assert.equal(b.readBusTimetable(kmb('258P','outbound','999'),undefined,now).status,'missing');
 assert.equal(b.readBusTimetable({source:'citybus',number:'258P',direction:'outbound'},undefined,now).status,'missing');
 // Same-number providers never borrow each other's service variant timetable.
 const key=Object.keys(data.records).find(k=>JSON.parse(k)[0]==='citybus'&&data.records[k].td[0].includes('+'));
 const i=identity(key);assert.equal(b.readBusTimetable(i,undefined,now).record.td[0].includes('CTB'),true);
 assert.equal(b.readBusTimetable({...i,source:'mtrBus',referenceId:i.number,lineRef:'unverified'},undefined,now).status,'missing');
});
test('FB-12 Hong Kong service dates, holiday exceptions, additions/removals and >24h semantics are preserved',t=>{
 const h=harness();t.after(h.close);const b=h.load('bus-timetable'),copy=h.load('i18n').messages.en.busTimetable;
 assert.equal(b.hongKongServiceDate(Date.parse('2026-12-24T15:59:59Z')),'2026-12-24');
 assert.equal(b.hongKongServiceDate(Date.parse('2026-12-24T16:00:00Z')),'2026-12-25');
 assert.equal(b.calendarServes(data.calendars['287'],'2026-12-24'),true);assert.equal(b.calendarServes(data.calendars['287'],'2026-12-25'),false);
 assert.equal(b.calendarServes(data.calendars['448'],'2026-12-25'),true);
 assert.equal(b.timetableTimestamp('2026-12-24',25*3600),Date.parse('2026-12-25T01:00:00+08:00'));
 assert.equal(b.busTimeText(25*3600,copy),'01:00 (next day)');
 assert.equal(b.calendarServes({week:[0,0,0,0,0,0,0],start:'20200101',end:'20991231',exceptions:[['20261208',1]]},'2026-12-08'),true);
 assert.equal(b.calendarServes({week:[1,1,1,1,1,1,1],start:'20200101',end:'20991231',exceptions:[['20261208',2]]},'2026-12-08'),false);
});
test('FB-12 classification uses official fields and calendars, never route-number prefixes or fare-only flags',t=>{
 const h=harness();t.after(h.close);const b=h.load('bus-timetable');
 const base={number:'NFAKE',mode:'R',special:'2',days:{x:{fixed:[3600],frequency:[]}}};
 const calendars={x:{week:[1,1,1,1,1,1,1]}};
 assert.equal(b.busServiceKind(base,calendars),undefined);
 for(const [mode,expected] of [['A','allDay'],['N','night'],['NT','nightHours'],['T','hours']])assert.equal(b.busServiceKind({...base,mode},calendars),expected);
 calendars.x.week=[1,1,1,1,1,0,0];assert.equal(b.busServiceKind({...base,mode:'T'},calendars),'daysHours');
 assert.equal(b.busServiceKind({...base,mode:'T',days:{x:{fixed:[],frequency:[[0,86400,600]]}}},calendars),'days');
});
test('FB-12 missing, stale and changed sequences fail safely, and limited-empty ETA never changes underlying predictions',t=>{
 const h=harness();t.after(h.close);const b=h.load('bus-timetable');const i=kmb('258P'),record=b.readBusTimetable(i,undefined,now).record;
 assert.equal(b.readBusTimetable(i,{stops:[{seq:1,id:'wrong-stop'}]},now).status,'changed');
 assert.equal(b.readBusTimetable(i,{destination:{zh:'另一終點',en:'Another destination'}},now).status,'changed');
 assert.equal(b.readBusTimetable(i,undefined,now+b.busTimetableMaxAge).status,'stale');
 const target={...i,stopId:'55E3A1A6E995A9CB',stopSeq:1},empty={target,entries:[],match:'empty',receivedAt:now,generatedAt:now};
 const saved=JSON.stringify(empty);assert(b.hideLimitedEmptyEta(i,empty,undefined,now));assert.equal(JSON.stringify(empty),saved);
 assert(!b.hideLimitedEmptyEta(i,{...empty,entries:[{arrivalAt:now+60000}]},undefined,now));
 assert(!b.hideLimitedEmptyEta(i,empty,new (h.load('bus-data').BusFeedError)('network'),now));
 assert(!b.hideLimitedEmptyEta(i,{...empty,receivedAt:now-120000,generatedAt:now-120000},undefined,now));
 assert(!b.hideLimitedEmptyEta({...i,serviceType:'999'},empty,undefined,now));
 assert(b.hideLimitedEmptyEta(i,{...empty,message:'Official suspension notice'},undefined,now),'Only the empty placeholder is hidden; the UI retains notices separately');
 const normalKey=Object.keys(data.records).find(k=>data.records[k].mode==='R'&&data.records[k].special==='0');
 assert(!b.hideLimitedEmptyEta(identity(normalKey),empty,undefined,now));
 assert(record);
});

for(const locale of ['zh-HK','en'])test('FB-12 actual detail sheet follows selected direction and closes without changing map identity ('+locale+')',async t=>{
 const h=require('./helpers/bus-variant-harness.cjs').harness(locale);t.after(h.close);
 await h.advance(Date.parse('2026-12-22T12:00:00+08:00')-Date.now());
 const index=require('../assets/data/nearby-stop-routes.json').sources.kmbLwb;
 for(const bound of ['O','I']){const row=index.routes.find(r=>r[0]==='258P'&&r[1]===bound&&r[2]==='1');h.routes.push({source:'kmbLwb',id:`KMB-LWB:258P:${bound}:1`,number:'258P',direction:bound==='O'?'outbound':'inbound',serviceType:'1',origin:{zh:row[6]??'',en:row[7]??''},destination:{zh:row[3],en:row[4]}});}
 const boarding=h.evidence.get(h.load('bus-stops').routeStopKey(kmb('258P'))).stops[0];
 await h.mount('KMB-LWB:258P:O:1',{stopId:boarding.id,stopSeq:String(boarding.seq)});const beforeTarget=h.names('SelectedStopCard')[0].props.visit.target;const requests=h.requests.length;const copy=h.load('i18n').messages[locale].busTimetable;
 h.nodes().find(n=>n.props.accessibilityLabel===copy.title).props.onPress();h.render();
 assert.equal(h.names('SelectedStopCard')[0].props.visit.target,beforeTarget,'Opening the sheet preserves the ETA target reference');assert.equal(h.requests.length,requests);
 let sheet=h.names('BusTimetableSheet')[0];assert.equal(sheet.props.identity.direction,'outbound');
 assert.equal(h.load('bus-timetable').readBusTimetable(sheet.props.identity,{stops:sheet.props.stops}).record.td[1],'1090');
 let body=h.renderComponent(sheet.type,sheet.props);
 const texts=()=>h.nodes(body).filter(n=>n.type==='AppText').map(n=>n.props.children).flat().join(' ');
 assert(texts().includes(copy.origin));assert(texts().includes(copy.frequency('06:50','07:02',720)));assert(!texts().includes('07:15 · 07:27'),'Frequency rows are not expanded into invented exact times');
 h.direction('inbound');sheet=h.names('BusTimetableSheet')[0];assert.equal(sheet.props.identity.direction,'inbound');
 assert.equal(h.load('bus-timetable').readBusTimetable(sheet.props.identity,{stops:sheet.props.stops}).record.td[1],'8558');
 body=h.renderComponent(sheet.type,sheet.props);assert(texts().includes(copy.frequency('15:50','17:20',1800)));
 sheet.props.onClose();h.render();assert.equal(h.names('BusTimetableSheet').length,0);
 const map=h.nodes().find(n=>n.props.accessibilityLabel===h.load('i18n').messages[locale].busMap.open);map.props.onPress();assert.equal(h.maps.at(-1).params.routeId,'KMB-LWB:258P:I:1');
});

test('FB-12-FIX1 XML classification is independent of GTFS, including both NA37 directions and other N/NA services',t=>{
 const h=harness();t.after(h.close);const b=h.load('bus-timetable');
 for(const [number,direction] of [['NA37','inbound'],['NA31','inbound'],['N118','outbound'],['N121','outbound'],['N290','inbound']]) {
  const i=kmb(number,direction),profile=b.readBusService(i,undefined,now);assert(profile,number+direction);
  assert(['night','nightHours'].includes(b.xmlBusServiceKind(profile)));
  assert.equal(b.readBusTimetable(i,undefined,now).status,number==='N290'?'missing':'available',number);
  assert(b.hideLimitedEmptyEta(i,{target:{...i,stopId:'test',stopSeq:1},entries:[],match:'empty',receivedAt:now,generatedAt:now},undefined,now));
 }
 assert.equal(b.xmlBusServiceKind(b.readBusService(kmb('NA37','outbound'),undefined,now)),'nightHours');
 assert.equal(b.readBusTimetable(kmb('NA37','outbound'),undefined,now).status,'available');
 assert.equal(b.readBusService(kmb('NA37','outbound','999'),undefined,now),undefined);
 assert.equal(b.readBusService({source:'citybus',number:'NA37',direction:'outbound'},undefined,now),undefined);
 assert.equal(b.readBusService(kmb('NA37'),{destination:{zh:'其他終點',en:'Other destination'}},now),undefined);
 assert.equal(b.readBusService(kmb('NA37','inbound'),{stops:[{seq:1,id:'changed'}],destination:{zh:'其他終點',en:'Other destination'}},now),undefined);
 const ordinary=b.readBusService(kmb('102'),undefined,now);assert(ordinary);assert.equal(b.xmlBusServiceKind(ordinary),undefined);
 const limitedKey=Object.keys(data.services).find(k=>!data.records[k]&&data.services[k].mode==='T');
 assert.equal(b.xmlBusServiceKind(b.readBusService(identity(limitedKey),undefined,now)),'daysOrHours');
 const i=kmb('NA37'),empty={target:{...i,stopId:'test',stopSeq:1},entries:[],match:'empty',receivedAt:now,generatedAt:now};
 assert(!b.hideLimitedEmptyEta(i,{...empty,entries:[{arrivalAt:now+60000}]},undefined,now));
 assert(!b.hideLimitedEmptyEta(i,empty,new(h.load('bus-data').BusFeedError)('network'),now));
 assert(b.hideLimitedEmptyEta(i,{...empty,message:'Official notice'},undefined,now));
});

test('FB-12-FIX1 960P date-specific windows and meaningful calendar ranges',t=>{
 const h=harness();t.after(h.close);const b=h.load('bus-timetable');const r=b.readBusTimetable(kmb('960P'),undefined,now).record;
 assert.deepEqual(b.serviceWindow(r),[23400,46800]);
 assert(b.serviceWindowVaries(r));assert(!b.serviceWindowVaries({...r,days:{'287':r.days['287']}}));
 assert.deepEqual(b.serviceWindow(r,'2026-12-08'),[23400,36000]);
 assert.deepEqual(b.serviceWindow(r,'2026-12-12'),[26100,36000]);
 assert.deepEqual(b.serviceWindow(r,'2026-12-13'),[36000,46800]);
 assert.deepEqual(b.serviceWindow(r,'2026-12-25'),[36000,46800]);
 const base={week:[1,1,1,1,1,1,1],exceptions:[]};
 assert.deepEqual(b.calendarDateRange({...base,start:'20200101',end:'20991231'}),{start:'',end:''});
 assert.deepEqual(b.calendarDateRange({...base,start:'20260901',end:'20261231'}),{start:'20260901',end:'20261231'});
 assert.deepEqual(b.calendarDateRange({...base,start:'20260901',end:'20991231'}),{start:'20260901',end:''});
});

for(const locale of ['zh-HK','en'])test('FB-12-FIX3 NA37 fixed departures and complete 960P service-day groups ('+locale+')',async t=>{
 let h=require('./helpers/bus-variant-harness.cjs').harness(locale);t.after(h.close);
 await h.advance(Date.parse('2026-12-22T12:00:00+08:00')-Date.now());
 const index=require('../assets/data/nearby-stop-routes.json').sources.kmbLwb;
 for(const number of ['NA37','960P']){const row=index.routes.find(r=>r[0]===number&&r[1]===(number==='NA37'?'I':'O')&&r[2]==='1');h.routes.push({source:'kmbLwb',id:`KMB-LWB:${number}:${number==='NA37'?'I':'O'}:1`,number,direction:number==='NA37'?'inbound':'outbound',serviceType:'1',origin:{zh:'',en:''},destination:{zh:row[3],en:row[4]}});}
 const copy=h.load('i18n').messages[locale].busTimetable;
 const text=tree=>h.nodes(tree).filter(n=>n.type==='AppText').map(n=>n.props.children).flat().join(' ');
 await h.mount('KMB-LWB:NA37:I:1');const hint=h.names('BusServiceHint')[0];assert(hint);
 assert(text(h.renderComponent(hint.type,hint.props)).includes(copy.kinds.nightHours));
 h.nodes().find(n=>n.props.accessibilityLabel===copy.title).props.onPress();h.render();
 let sheet=h.names('BusTimetableSheet')[0];let body=h.renderComponent(sheet.type,sheet.props);
 assert(!text(body).includes(copy.missing));assert(text(body).includes('00:20'));assert(text(body).includes('02:25'));
 sheet.props.onClose();h.render();
 h=require('./helpers/bus-variant-harness.cjs').harness(locale);t.after(h.close);await h.advance(Date.parse('2026-12-22T12:00:00+08:00')-Date.now());
 const row=index.routes.find(r=>r[0]==='960P'&&r[1]==='O'&&r[2]==='1');h.routes.push({source:'kmbLwb',id:'KMB-LWB:960P:O:1',number:'960P',direction:'outbound',serviceType:'1',origin:{zh:'',en:''},destination:{zh:row[3],en:row[4]}});
 await h.mount('KMB-LWB:960P:O:1');
 const overall=h.names('BusServiceHint')[0];assert(text(h.renderComponent(overall.type,overall.props)).includes(copy.overallWindow('06:30','13:00')));
 h.nodes().find(n=>n.props.accessibilityLabel===copy.title).props.onPress();h.render();sheet=h.names('BusTimetableSheet')[0];
 const render=()=>h.renderComponent(sheet.type,sheet.props);body=render();
 const sheetHint=h.nodes(body).find(n=>n.type?.name==='BusServiceHint');assert.equal(sheetHint.props.showWindow,false);
 assert(!text(h.renderComponent(sheetHint.type,sheetHint.props)).includes('06:30'),'No cross-date aggregate window in the sheet');
 assert(text(body).includes(copy.firstLast('06:30','10:00')));
 assert(text(body).includes(copy.firstLast('07:15','10:00')));
 assert(text(body).includes(copy.firstLast('10:00','13:00')),'Other days remain available for planning');
 assert(!text(body).includes('2020-01-01'));assert(!text(body).includes('2099-12-31'));
 assert(!h.nodes(body).some(n=>[copy.next,copy.previous].includes(n.props.accessibilityLabel)));
 assert(!Object.values(copy.dateStatus).some(message=>text(body).includes(message)));
 assert(!text(body).includes(copy.applies));
 const sections=h.nodes(body).filter(n=>n.type==='View'&&n.props.style?.backgroundColor);
 assert.equal(new Set(sections.map(n=>n.props.style.backgroundColor)).size,1,'No selected-date colour');
 assert.equal(sections.length,3);
 const labels=['1111100','0000010','0000001'].map(pattern=>h.load('bus-timetable').calendarLabel(Object.values(data.calendars).find(c=>c.week.join('')===pattern),copy));
 for(const label of labels)assert(text(body).includes(label));
 assert(!h.nodes(body).some(n=>n.props.children===copy.exceptions),'No exception disclosure');
 assert(!h.nodes(body).some(n=>['chevron.up','chevron.down'].includes(n.props.name)));
});

test('FB-12-FIX2 B15 official bidirectional calendars, holidays, midnight and verified destination aliases',async t=>{
 const h=harness();t.after(h.close);const b=h.load('bus-timetable'),copy=h.load('i18n').messages['zh-HK'].busTimetable;
 const saved=JSON.stringify(data.calendars),expected=copy.onlyDays(copy.withHolidays([copy.weekdays[5],copy.weekdays[6]].join(copy.daySeparator)));
 const index=require('../assets/data/nearby-stop-routes.json').sources.citybus;
 for(const direction of ['outbound','inbound']) {
  const i={source:'citybus',number:'B15',direction},key=h.load('bus-stops').routeStopKey(i);
  const row=index.routes.find(r=>r[0]==='B15'&&r[1]===(direction==='outbound'?'O':'I'));
  const destination={zh:row[3],en:row[4]},ctx={destination};
  const result=b.readBusTimetable(i,ctx,now),profile=b.readBusService(i,ctx,now);
  assert.equal(result.status,'available');assert(profile);assert.equal(profile.mode,'T');assert.equal(profile.special,'1');
  assert.equal(b.serviceDaysSummary(result.record,copy),expected);
  assert.deepEqual(b.serviceWindow(result.record),[21600,88200]);
  for(const [date,status] of [['2026-12-08','noService'],['2026-12-12','serves'],['2026-12-13','serves'],['2026-12-25','serves']])assert.equal(b.serviceDateStatus(result.record,date),status,date);
  assert(data.calendars['480'].exceptions.some(([d,type])=>d==='20261225'&&type===1));
  assert.equal(b.timetableTimestamp('2026-12-12',88200),Date.parse('2026-12-13T00:30:00+08:00'));
  assert.equal(b.serviceDateStatus(result.record,'2026-12-14'),'noService','Sunday departures after midnight retain their Sunday service date');
  const target={...i,stopId:'003977',stopSeq:direction==='outbound'?2:18},empty={target,entries:[],match:'empty',receivedAt:now,generatedAt:now};
  assert(b.hideLimitedEmptyEta(i,empty,undefined,now,destination));
  const record=data.records[key];delete data.records[key];
  try {assert.equal(b.readBusTimetable(i,ctx,now).status,'missing');assert(b.readBusService(i,ctx,now));assert(b.hideLimitedEmptyEta(i,empty,undefined,now,destination));}
  finally {data.records[key]=record;}
  assert.equal(b.readBusService(i,{destination:{zh:'另一目的地',en:'Another terminus'}},now),undefined);
  assert.equal(b.readBusTimetable(i,{destination:{zh:'另一目的地',en:'Another terminus'}},now).status,'changed');
  assert.equal(b.readBusService(i,{destination,stops:[{seq:1,id:'changed'}]},now),undefined);
 }
 assert.equal(JSON.stringify(data.calendars),saved,'Correct official calendars remain untouched');
 assert.equal(b.serviceDateStatus(undefined,'2026-12-08'),'unknown');
 const r=b.readBusTimetable({source:'citybus',number:'B15',direction:'outbound'},undefined,now).record;
 assert.equal(b.serviceDateStatus({...r,partial:true},'2026-12-08'),'unknown');
 assert.equal(b.serviceDaysSummary({...r,partial:true},copy),undefined,'A partial timetable cannot prove exclusive service days');
 assert.equal(b.serviceDateStatus(r,'2026-12-08',{}),'unknown');
 const irregular={...data.calendars['480'],exceptions:[...data.calendars['480'].exceptions,['20261208',1]]};
 assert.equal(b.serviceDaysSummary(r,copy,{'480':irregular}),undefined,'Extra non-holiday dates prevent an only-weekends claim');
 const removed={...data.calendars['480'],exceptions:[['20261212',2]]};
 assert.equal(b.serviceDateStatus(r,'2026-12-12',{'480':removed}),'noService');
});

for(const locale of ['zh-HK','en'])for(const direction of ['outbound','inbound'])test(`FB-12-FIX4 B15 ${direction} keeps service-day headings and exact boarding without exception controls (${locale})`,async t=>{
 const h=require('./helpers/bus-variant-harness.cjs').harness(locale);t.after(h.close);
 await h.advance(now-Date.now());
 const raw=require('../assets/data/bus-service-mapping.json').citybus.find(r=>r.number==='B15');
 h.routes.push(...h.load('bus-routes').parseBusCatalogue('citybus',{data:[{co:'CTB',route:'B15',orig_tc:raw.catalogue[0],orig_en:raw.catalogue[1],dest_tc:raw.catalogue[2],dest_en:raw.catalogue[3]}]}));
 const nearby=h.load('nearby-stop-routes'),station=await nearby.readStationRoutes('citybus','003977');
 const route=station.routes.find(r=>r.target.number==='B15'&&r.target.direction===direction);assert(route);
 const href=nearby.nearbyRouteHref(route.target);
 assert.equal(href.params.direction,direction);assert.equal(href.params.stopId,'003977');
 assert.equal(href.params.stopSeq,direction==='outbound'?'2':'18');
 await h.mount(href.params.routeId,href.params,false);
 const visit=h.names('SelectedStopCard')[0].props.visit;
 assert.equal(visit.target.direction,direction);assert.equal(visit.target.stopId,'003977');assert.equal(visit.target.stopSeq,Number(href.params.stopSeq));
 const copy=h.load('i18n').messages[locale].busTimetable;
 const text=tree=>h.nodes(tree).filter(n=>n.type==='AppText').map(n=>n.props.children).flat().join(' ');
 const hint=h.names('BusServiceHint')[0];
 assert(text(h.renderComponent(hint.type,hint.props)).includes(copy.onlyDays(copy.withHolidays([copy.weekdays[5],copy.weekdays[6]].join(copy.daySeparator)))));
 h.nodes().find(n=>n.props.accessibilityLabel===copy.title).props.onPress();h.render();
 let sheet=h.names('BusTimetableSheet')[0];
 assert.equal(sheet.props.identity.direction,direction);
 const before=h.requests.length;
 const render=()=>h.renderComponent(sheet.type,sheet.props);
 let body=render();
 assert(!h.nodes(body).some(n=>[copy.next,copy.previous].includes(n.props.accessibilityLabel)));
 assert(!Object.values(copy.dateStatus).some(message=>text(body).includes(message)));
 assert(!text(body).includes(copy.applies));
 assert(text(body).includes(h.load('bus-timetable').calendarLabel(data.calendars['480'],copy)));
 assert(text(body).includes(copy.frequency('06:00',direction==='outbound'?'23:00':'21:30',1800)));
 assert(text(body).includes(h.load('bus-timetable').busTimeText(88200,copy)));
 assert(text(body).includes(copy.crossMidnight));
 assert(!text(body).includes('2020-01-01'));assert(!text(body).includes('2099-12-31'));
 assert(!h.nodes(body).some(n=>n.props.children===copy.exceptions));
 assert(!h.nodes(body).some(n=>['chevron.up','chevron.down'].includes(n.props.name)));
 assert(!h.nodes(body).some(n=>n.props.accessibilityState?.expanded!==undefined));
 assert(!text(body).includes('2026-12-25'),'Routine holidays remain in the heading, without an exception list');
 assert(text(body).includes(copy.source));assert(text(body).includes(copy.updated(data.updatedOn)));
 assert(h.nodes(body).some(n=>n.props.accessibilityRole==='link'&&h.nodes(n).some(n=>n.props.children===copy.official)));
 assert(text(body).indexOf(copy.frequency('06:00',direction==='outbound'?'23:00':'21:30',1800))<text(body).indexOf(copy.disclaimer),'Actual timetable precedes secondary explanation');
 assert.equal(h.requests.length,before,'Opening the sheet adds no ETA or timetable request');
 assert.equal(h.names('SelectedStopCard')[0].props.visit.target.stopId,'003977');
});

for(const locale of ['zh-HK','en'])test(`FB-12-FIX4 important date changes remain concise, finite dates stay visible, and calendars are untouched (${locale})`,async t=>{
 const h=require('./helpers/bus-variant-harness.cjs').harness(locale);t.after(h.close);await h.advance(now-Date.now());
 const b=h.load('bus-timetable'),pack=b.busTimetableData(),key=h.load('bus-stops').routeStopKey(kmb('960P'));
 const original=pack.records[key],calendars=pack.calendars,saved=JSON.stringify(calendars);
 const copy=h.load('i18n').messages[locale].busTimetable,Sheet=h.load('components/bus-timetable').BusTimetableSheet;
 const base={week:[1,1,1,1,1,1,1],start:'20200101',end:'20991231',exceptions:[]};
 const fixtures=[
  {calendar:{...base,week:[0,0,0,0,0,0,0],exceptions:[['20261225',1]]},notes:[`${copy.added}: 2026-12-25`]},
  {calendar:{...base,exceptions:[['20261208',2],['20261209',2],['20261210',2],['20261225',2]]},notes:[`${copy.removed}: 2026-12-08–2026-12-10${copy.daySeparator}2026-12-25`]},
  {calendar:{...base,start:'20261220',end:'20261231',exceptions:[['20270105',1]]},notes:[copy.valid('2026-12-20','2026-12-31'),`${copy.added}: 2027-01-05`]},
 ];
 try {
  pack.records[key]={...original,days:{fixture:{fixed:[23400,36000],frequency:[]}}};
  for(const {calendar,notes}of fixtures){
   const input=JSON.stringify(calendar);pack.calendars={...calendars,fixture:calendar};
   const body=h.renderComponent(Sheet,{identity:kmb('960P'),onClose(){}});
   const text=h.nodes(body).filter(n=>n.type==='AppText').map(n=>n.props.children).flat().join(' ');
   for(const note of notes)assert(text.includes(note),note);
   assert(text.includes(copy.firstLast('06:30','10:00')));assert(text.includes('06:30 · 10:00'));
   assert(!text.includes(copy.exceptions));assert(!h.nodes(body).some(n=>n.props.accessibilityState?.expanded!==undefined));
   assert.equal(JSON.stringify(calendar),input,'UI filtering never changes the source calendar');
   for(const [date,type]of calendar.exceptions)assert.equal(b.calendarServes(calendar,`${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}`),type===1);
  }
 } finally {pack.records[key]=original;pack.calendars=calendars;}
 assert.equal(JSON.stringify(pack.calendars),saved);
});

test('FB-12-FIX1 compiler refuses mixed variant classes and ignores fare-only differences',()=>{
 const {execFileSync}=require('node:child_process');const {resolve}=require('node:path');
 const code=`import importlib.util
s=importlib.util.spec_from_file_location('builder',${JSON.stringify(resolve(__dirname,'build-bus-timetables.py'))})
b=importlib.util.module_from_spec(s);s.loader.exec_module(b)
assert b.classification_flags([{'SERVICE_MODE':'R','SPECIAL_TYPE':'0'},{'SERVICE_MODE':'T','SPECIAL_TYPE':'1'}]) is None
assert b.classification_flags([{'SERVICE_MODE':'N','SPECIAL_TYPE':'0'},{'SERVICE_MODE':'NT','SPECIAL_TYPE':'1'}]) is None
assert b.classification_flags([{'SERVICE_MODE':'R','SPECIAL_TYPE':'0'},{'SERVICE_MODE':'R','SPECIAL_TYPE':'2'}])==('R',False)
assert b.classification_flags([{'SERVICE_MODE':'NT','SPECIAL_TYPE':'1'},{'SERVICE_MODE':'NT','SPECIAL_TYPE':'3'}])==('NT',True)
`;
 execFileSync('python3',['-c',code]);
});

test('1.6 timetable coverage validates each current operator path, reverse uniqueness and destination',async t=>{
 const h=harness();t.after(h.close);
 const b=h.load('bus-timetable'),index=await h.load('bus-route-variants').readBusVariantEvidence();
 const seen=new Set();
 assert.equal(index.size,2410);
 assert.equal(Object.keys(data.records).length+data.coverage.unmapped.length,index.size);
 for(const [key,record] of Object.entries(data.records)){
  const i={...identity(key),number:record.number},ctx=index.get(key);
  assert(ctx,key);
  assert.equal(b.readBusTimetable(i,ctx,now).status,'available',key);
  assert.equal(b.readBusTimetable(i,{...ctx,destination:{zh:'其他終點',en:'Other'}},now).status,'changed',key);
  const pair=[i.source,...record.td.slice(1)].join('/');
  assert(!seen.has(pair),pair);seen.add(pair);
  for(const id of Object.keys(record.days))assert(data.calendars[id],key);
 }
 for(const key of data.coverage.unmapped)assert(index.has(key)&&!data.records[key],key);
});

test('1.6 A34, 606, A11 and K65 use explicit TD directions without copying across variants',t=>{
 const h=harness();t.after(h.close);const b=h.load('bus-timetable');
 const pair=i=>b.readBusTimetable(i,undefined,now).record?.td.slice(1).join('/');
 assert.deepEqual(['1','2','3','4'].map(v=>pair(kmb('A34','outbound',v))),['8803/1','8804/1','1000047/1','1000049/1']);
 assert.deepEqual(['1','2','3'].map(v=>pair(kmb('A34','inbound',v))),['8803/2','1000047/2',undefined]);
 const city=(number,direction)=>pair({source:'citybus',number,direction});
 assert.equal(city('606','outbound'),'1259/2');assert.equal(city('606','inbound'),undefined);
 assert.equal(pair(kmb('606','outbound','4')),'1563/1');
 for(const [direction,lineRef,seq] of [['inbound','K65_YLS',2],['outbound','K65_LFS',1]]){
  assert.equal(city('A11',direction),'1672/'+seq);
  assert.equal(pair({source:'mtrBus',number:'K65',referenceId:'K65',lineRef,direction}),'1876/'+seq);
 }
});

test('1.6 every boarding path has a verified service profile or an explicit gap, never both',async t=>{
 const h=harness();t.after(h.close);
 const b=h.load('bus-timetable'),index=await h.load('bus-route-variants').readBusVariantEvidence();
 const {unresolved,mapped}=data.serviceCoverage;
 assert.equal(Object.keys(data.services).length+Object.keys(unresolved).length,index.size);
 const counts={};
 for(const [key,ctx] of index){
  const i=identity(key),profile=b.readBusService(i,ctx,now);
  if(unresolved[key]){
   assert(!profile&&!data.services[key]&&!data.records[key],key);
   continue;
  }
  assert(profile?.tdRoutes.length,key);
  counts[i.source]=(counts[i.source]??0)+1;
  assert.equal(profile.signature,b.timetableStopSignature(ctx.stops),key);
  assert.equal(b.readBusService(i,{...ctx,destination:{zh:'其他終點',en:'Different terminus'}},now),undefined,key);
  assert.equal(b.readBusService(i,{...ctx,stops:ctx.stops.slice(1)},now),undefined,key);
  if(data.records[key])assert(profile.tdRoutes.includes(data.records[key].td[1]),key);
 }
 assert.deepEqual(counts,mapped);
});

test('1.6 classification without departures respects direction, variant, operator, stale data and ETA errors',t=>{
 const h=harness();t.after(h.close);const b=h.load('bus-timetable');
 const city=(number,direction='outbound')=>({source:'citybus',number,direction});
 for(const [i,kind] of [
  [kmb('36','outbound','2'),'nightHours'],[kmb('NA30','inbound'),'nightHours'],
  [kmb('118','inbound','3'),'daysOrHours'],[city('701S'),'nightHours'],[city('N796'),'night'],
  [city('N8P','inbound'),'night'],[{source:'nlb',number:'XB2',routeId:'113'},'daysOrHours'],
  [{source:'mtrBus',number:'K66',direction:'outbound',referenceId:'K66-1',lineRef:'K66_TT_YPH'},'daysOrHours']
 ]){
  const profile=b.readBusService(i,undefined,now);
  assert.equal(b.xmlBusServiceKind(profile),kind);
  assert.equal(b.readBusTimetable(i,undefined,now).status,'missing');
  const empty={target:{...i,stopId:'fixture',stopSeq:1},entries:[],match:'empty',receivedAt:now};
  assert(b.hideLimitedEmptyEta(i,empty,undefined,now));
  assert(!b.hideLimitedEmptyEta(i,{...empty,operatorErrors:[{source:'citybus',kind:'network'}]},undefined,now));
  assert(!b.hideLimitedEmptyEta(i,{...empty,entries:[{arrivalAt:now+60000}]},undefined,now));
  assert.equal(b.readBusService(i,undefined,now+b.busTimetableMaxAge),undefined);
 }
 for(const i of [kmb('36'),kmb('118','inbound')])assert.equal(b.readBusService(i,undefined,now).mode,'R');
 for(const i of [city('A28'),city('14'),kmb('273A','outbound','3'),kmb('N243'),city('260X','inbound')])
  assert.equal(b.readBusService(i,undefined,now),undefined);
});
