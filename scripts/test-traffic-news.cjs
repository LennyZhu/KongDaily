const assert=require('node:assert/strict');
const {test,mock}=require('node:test');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {sources,ui,nodes,text}=require('./helpers/traffic-news-harness.cjs');
const raw=readFileSync(resolve(__dirname,'fixtures/traffic-news/official-2026-12-08.xml'),'utf8');
const load=sources(),domain=load('traffic-news'),at=Date.parse('2026-12-08T13:00:00+08:00');
const sample=domain.parseTrafficNews(raw).messages[0];
function xml(fields={}) {
 let value=raw;
 for(const [key,content]of Object.entries(fields))value=value.replace(new RegExp(`<${key}(?:\\s*/>|>[\\s\\S]*?<\\/${key}>)`),`<${key}>${content}</${key}>`);
 return value;
}
const payload=fields=>domain.parseTrafficNews(xml(fields));
function state(messages=[sample],patch={}) {return {snapshot:{messages,clock:{wall:at,monotonic:1000}},now:{wall:at,monotonic:1000},readReady:true,readFailure:false,marks:{},loading:false,...patch};}
function memoryReads(clock=()=>at) {
 let disk={}; const writes=[];
 const options={clock,load:async()=>structuredClone(disk),save:async marks=>{disk=structuredClone(marks);writes.push(disk);}};
 const make=topic=>load('alert-read-state').createAlertReadStore(topic,options);
 return {make,writes,get disk(){return disk;}};
}
test('TD official bilingual XML, statuses, Hong Kong announcement time, empty/invalid and real coordinates',()=>{
 assert.equal(sample.key,'message:151322');assert.equal(sample.incident,'IN-26-08969');assert.equal(sample.id,'151322');
 assert.equal(sample.status,'UPDATED');assert(domain.isCurrentTrafficNews(sample),'Do not infer CLOSED from re-opened wording');
 assert(sample.content.zh.includes('解封'));assert(sample.content.en.includes('re-opened'));assert.equal(sample.point,undefined);
 assert.equal(sample.announcedAt,Date.parse('2026-12-08T12:45:00+08:00'));
 assert.equal(payload({INCIDENT_STATUS_EN:'CLOSED',INCIDENT_STATUS_CN:'完結'}).messages[0].status,'CLOSED');
 assert.equal(payload({INCIDENT_STATUS_EN:'OTHER',INCIDENT_STATUS_CN:'不明'}).messages[0].status,'UNKNOWN');
 assert.equal(payload({INCIDENT_STATUS_EN:'NEW',INCIDENT_STATUS_CN:'完結'}).messages[0].status,'UNKNOWN','Conflicting official statuses are not counted as active');
 const p=payload({LATITUDE:'22.3',LONGITUDE:'114.2'}).messages[0];assert.deepEqual(p.point,{latitude:22.3,longitude:114.2});
 assert.equal(payload({LATITUDE:'0',LONGITUDE:'0'}).messages[0].point,undefined);
 assert.equal(payload({LATITUDE:'bad',LONGITUDE:'114.2'}).messages[0].point,undefined);
 for(const empty of ['<list/>','<?xml version="1.0"?><list></list>'])assert.deepEqual(domain.parseTrafficNews(empty),{kind:'ready',messages:[]});
 for(const invalid of ['<html>error</html>',raw.replace('</message>',''),raw.replace('<ID>151322</ID>',''),raw.replace('2026-12-08T12:45:00','bad'),'<list><bad/></list>','<!DOCTYPE list><list/>'])assert.equal(domain.parseTrafficNews(invalid).kind,'invalid');
 const cdata=payload({CONTENT_EN:'<![CDATA[A < B & C]]>',CONTENT_CN:'A &amp; B &#x4E2D;'}).messages[0];
 assert.equal(cdata.content.en,'A < B & C');assert.equal(cdata.content.zh,'A & B 中');
});
test('Official message identity/version retains distinct messages under one incident and ignores refresh timestamps',()=>{
 const newer=xml({ANNOUNCEMENT_DATE:'2026-12-08T12:50:00'});
 const merged=raw.replace('</list>',newer.match(/<message>[\s\S]*?<\/message>/)[0]+'</list>');
 const parsed=domain.parseTrafficNews(merged);assert.equal(parsed.messages.length,1);assert.equal(parsed.messages[0].id,'151322');
 assert.equal(parsed.messages[0].version,sample.version);
 assert.equal(payload({CONTENT_EN:sample.content.en.replaceAll(' ', '\n  ')}).messages[0].version,sample.version,'Formatting alone is not material content');
 const two=raw.replace('</list>',xml({ID:'151999'}).match(/<message>[\s\S]*?<\/message>/)[0]+'</list>');
 assert.equal(domain.parseTrafficNews(two).messages.length,2,'Same accident is not evidence of the same official message');
 for(const fields of [{CONTENT_CN:'實質消息更新'},{INCIDENT_STATUS_EN:'NEW',INCIDENT_STATUS_CN:'最新情況'},{LOCATION_EN:'Another road'}])assert.notEqual(payload(fields).messages[0].version,sample.version);
});
test('Bilingual district/road/keyword search and nearby uses only actual coordinates',()=>{
 const point={latitude:22.3,longitude:114.2};
 const local={...sample,point},far={...sample,key:'far',point:{latitude:22.5,longitude:114.2}};
 assert.equal(domain.filterTrafficNews([sample],'prince edward').length,1);
 assert.equal(domain.filterTrafficNews([sample],'太子道').length,1);
 assert.equal(domain.filterTrafficNews([{...sample,district:{zh:'油尖旺',en:'Yau Tsim Mong'}}],'油尖旺').length,1);
 assert.equal(domain.filterTrafficNews([sample],'not found').length,0);
 assert.deepEqual(domain.filterTrafficNews([sample,local,far],'',point,true),[local]);
 assert.equal(domain.filterTrafficNews([sample,local],'',undefined,true).length,0);
 assert.equal(domain.filterTrafficNews([sample,local],'').length,2);
});
test('Shared XML client coalesces all entry requests, keeps valid cache on failure, expires honestly, and stops leases',async()=>{
 let now={wall:at,monotonic:1000},calls=0,reply,mode='pending';const timers=new Set();
 const isolated=sources({}, {setInterval(fn,ms){assert.equal(ms,60000);timers.add(fn);return fn;},clearInterval(fn){timers.delete(fn);}});
 const memory=memoryReads(()=>now.wall),reads=memory.make('traffic');await reads.hydrate();
 const store=isolated('traffic-news-store').createTrafficNewsStore({clock:()=>now,readStore:reads,request:async(url,options)=>{
  calls++;assert.equal(url,domain.trafficNewsSource.url);assert.equal(options.credentials,'omit');assert(options.headers.Accept.includes('xml'));
  if(mode==='fail')return new Response('',{status:503});
  if(mode==='empty')return new Response('<list/>');
  return new Promise(resolve=>reply=resolve);
 }});
 const a=store.acquire(),b=store.acquire();assert.equal(timers.size,1);assert.equal(calls,1);
 const work=store.refresh();assert.equal(store.refresh(),work);reply(new Response(raw));await work;
 assert.equal(isolated('traffic-news-store').trafficNewsView(store.getState()).active.length,1);
 await store.markPresented(store.getState().snapshot.messages);assert.equal(isolated('traffic-news-store').trafficNewsView(store.getState()).unread.length,0);
 await reads.forget([sample.key]);
 now={wall:at+60000,monotonic:61000};mode='fail';await store.refresh();
 assert(store.getState().failure);assert(isolated('traffic-news-store').trafficNewsView(store.getState()).fresh);
 const readWrites=memory.writes.length;await store.markPresented([sample]);assert.equal(memory.writes.length,readWrites,'Failed load is not marked');
 assert.equal(reads.getState().marks[sample.key],undefined);
 now={wall:at+300000,monotonic:301000};await store.refresh();assert(!isolated('traffic-news-store').trafficNewsView(store.getState()).fresh);
 assert.equal(isolated('traffic-news-store').trafficNewsView(store.getState()).active.length,0);
 a();assert.equal(timers.size,1);b();assert.equal(timers.size,0);
});

test('Actual traffic hook releases its shared lease on blur/background and resumes only once',()=>{
 let focus,activity,acquired=0,released=0,unsubscribed=0;
 const native={currentState:'active',addEventListener(_event,fn){activity=fn;return {remove(){activity=undefined;}};}};
 const store={getState:()=>state(),subscribe:()=>()=>unsubscribed++,acquire(){acquired++;return ()=>released++;},refresh(){}};
 const isolated=sources({react:{useState:fn=>[typeof fn==='function'?fn():fn,()=>{}],useCallback:fn=>fn},
  'expo-router':{useFocusEffect:fn=>{focus=fn;}},'react-native':{AppState:native},
  '@/traffic-news-store':{trafficNewsStore:store,trafficNewsView:load('traffic-news-store').trafficNewsView}});
 isolated('traffic-news-hooks').useTrafficNews();const cleanup=focus();assert.equal(acquired,1);
 native.currentState='background';activity('background');assert.equal(released,1);
 native.currentState='active';activity('active');activity('active');assert.equal(acquired,2);
 cleanup();assert.equal(released,2);assert.equal(unsubscribed,1);assert.equal(activity,undefined);
});
test('Read state survives restart; material updates reappear, time-only refreshes stay read, CLOSED then reopening is new',async()=>{
 let time=at,body=raw;const memory=memoryReads(()=>time),reads=memory.make('traffic');await reads.hydrate();
 const store=load('traffic-news-store').createTrafficNewsStore({clock:()=>({wall:time,monotonic:time-at}),readStore:reads,request:async()=>new Response(body)});
 await store.hydrate();await store.refresh();assert.equal(load('traffic-news-store').trafficNewsView(store.getState()).unread.length,1);
 await store.markPresented(store.getState().snapshot.messages);
 const restarted=memory.make('traffic');await restarted.hydrate();assert.equal(restarted.getState().marks[sample.key].version,sample.version);
 time+=60000;body=xml({ANNOUNCEMENT_DATE:'2026-12-08T12:50:00'});await store.refresh();assert.equal(load('traffic-news-store').trafficNewsView(store.getState()).unread.length,0);
 time+=60000;body=xml({ID:'151999'});await store.refresh();assert.equal(load('traffic-news-store').trafficNewsView(store.getState()).unread.length,1,'New official message ID is a new alert');
 time+=60000;body=xml({CONTENT_CN:'內容已更新'});await store.refresh();assert.equal(load('traffic-news-store').trafficNewsView(store.getState()).unread.length,1);
 await store.markPresented(store.getState().snapshot.messages);
 time+=60000;body=xml({INCIDENT_STATUS_EN:'CLOSED',INCIDENT_STATUS_CN:'完結'});await store.refresh();assert.equal(load('traffic-news-store').trafficNewsView(store.getState()).active.length,0);
 time+=60000;body=raw;await store.refresh();assert.equal(load('traffic-news-store').trafficNewsView(store.getState()).unread.length,1);
});
test('429 backoff and XML body deadline reuse the existing transport safeguards',async t=>{
 let time=at,calls=0;
 const memory=memoryReads(()=>time),reads=memory.make('traffic');await reads.hydrate();
 const store=load('traffic-news-store').createTrafficNewsStore({clock:()=>({wall:time,monotonic:time-at}),readStore:reads,request:async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'180'}});}});
 await store.refresh();time+=60000;await store.refresh();assert.equal(calls,1);time+=120000;await store.refresh();assert.equal(calls,2);
 mock.timers.enable({apis:['setTimeout']});t.after(()=>mock.timers.reset());
 const slow=load('traffic-news-store').createTrafficNewsStore({readStore:reads,request:async()=>({status:200,headers:new Headers(),text:()=>new Promise(()=>{})})});
 const pending=slow.refresh();await Promise.resolve();mock.timers.tick(8000);await pending;assert.equal(slow.getState().failure,'failed');
});
for(const locale of ['zh-HK','en'])test(`Actual Home/shortcut/page: unread-only Home, no empty gap, search/nearby and failures (${locale})`,()=>{
 const h=ui(locale),copy=h.load('i18n').messages[locale].trafficNews;
 const {HomeTrafficNews,TrafficNewsShortcut}=h.load('components/traffic-news-ui');
 for(const value of [state([]),state([sample],{readReady:false}),state([sample],{snapshot:undefined,loading:true}),state([sample],{now:{wall:at+300000,monotonic:301000}}),state([sample],{marks:{[sample.key]:{version:sample.version,readAt:at}}})]){
  h.sample=value;assert.equal(h.mount(HomeTrafficNews),null);
 }
 h.sample=state();h.mount(HomeTrafficNews);assert(h.tree.props.accessibilityLabel.includes(copy.newAlerts(1)));assert(!h.text().includes(copy.source));
 h.nodes().find(n=>n.type==='Pressable').props.onPress();assert.equal(h.pushes.at(-1),'/traffic-news');
 h.sample=state([sample],{failure:'failed'});h.render();assert(h.text().includes(copy.cachedShort));assert(h.tree.props.accessibilityLabel.includes(copy.cached(h.load('next-train-time').formatHongKongTime(at))));
 h.mount(TrafficNewsShortcut);assert(h.text().includes('1'));h.sample=state([]);h.render();assert(h.nodes().some(n=>n.type==='Pressable'));assert(!h.text().includes('0'));
 const Page=h.load('app/traffic-news').default;
 h.sample=state();h.mount(Page);assert.equal(h.marked.at(-1).length,1);assert(h.text().includes(copy.announced(h.load('next-train-time').formatHongKongTime(sample.announcedAt))));
 h.nodes().find(n=>n.type==='TextInput').props.onChangeText('missing');h.render();assert(h.text().includes(copy.noMatches));
 h.nodes().find(n=>n.type==='TextInput').props.onChangeText('');h.render();
 h.nodes().find(n=>n.type==='Filters').props.onSelect('nearby');h.render();assert(h.text().includes(copy.noPosition));
 const point={latitude:22.3,longitude:114.2};h.reference={kind:'current',point,locatedAt:at};h.sample=state([{...sample,point}]);h.render();assert(h.text().includes(copy.currentLocation));
 h.sample=state([sample],{failure:'failed'});const before=h.marked.length;h.render();assert.equal(h.marked.length,before);
 h.sample=state([],{snapshot:undefined,failure:'failed'});h.render();assert(h.text().includes(copy.failed));assert(!h.text().includes(copy.empty));
 h.sample=state([]);h.render();assert(h.text().includes(copy.empty));
});
for(const locale of ['zh-HK','en'])test(`FB-13-FIX2 Home notification bar keeps counts, removes all body text and retains cached status (${locale})`,()=>{
 const h=ui(locale),copy=h.load('i18n').messages[locale].trafficNews,Home=h.load('components/traffic-news-ui').HomeTrafficNews;
 for(const count of [1,2,18]){
  const messages=Array.from({length:count},(_,i)=>({...sample,key:'message:'+i,version:'fixture-'+i,announcedAt:at-i,
   content:{zh:`官方摘要 ${i}，保留完整原文。`,en:`Official summary ${i}, preserving the full original text.`}}));
  h.sample=state(messages);h.mount(Home);
  const title=h.nodes().find(n=>n.type==='AppText'&&n.props.children===copy.title);
  const badge=h.nodes().find(n=>n.type==='AppText'&&n.props.children===count);
  const heading=h.nodes().find(n=>n.type==='View'&&n.props.children?.includes?.(title)&&n.props.children?.includes?.(badge));
  assert(heading,'Title and count share the heading flow');assert.equal(badge.props.variant,'caption');assert.equal(badge.props.tone,'primary');
  assert(h.tree.props.accessibilityLabel.includes(copy.newAlerts(count)));
  for(const message of messages){assert(!h.text().includes(domain.trafficText(message.content,locale)));assert(!h.tree.props.accessibilityLabel.includes(domain.trafficText(message.content,locale)));}
  assert(!h.text().includes(copy.source));assert(!h.text().includes(copy.checked(h.load('next-train-time').formatHongKongTime(at))));
  assert.equal(h.nodes().filter(n=>n.type==='AppText').length,2,'Only title and unread number in normal state');
  assert.equal(h.nodes().filter(n=>n.type==='Icon').length,2,'Message and chevron icons only');
  h.nodes().find(n=>n.type==='Pressable').props.onPress();assert.equal(h.pushes.at(-1),'/traffic-news');
  h.sample=state(messages,{failure:'failed'});h.render();assert(h.text().includes(copy.cachedShort));assert(h.tree.props.accessibilityLabel.includes(copy.cached(h.load('next-train-time').formatHongKongTime(at))));
  if(count>1){
   h.sample=state(messages,{marks:{[messages[0].key]:{version:messages[0].version,readAt:at}}});h.render();
   assert(h.tree.props.accessibilityLabel.includes(copy.newAlerts(count-1)));assert(h.nodes().some(n=>n.type==='AppText'&&n.props.children===count-1));
  }
 }
});
test('Bounded read metadata has retention and topic namespaces, without v16 schema or other rows changing',async t=>{
 const h=require('./helpers/mtr-bus-harness.cjs').harness();t.after(h.close);
 const db=await h.load('database').getDatabase();
 await db.runAsync('INSERT INTO weather_cache VALUES(?,?,?,?,?)','warnsum','en',1,2,'{"weather":"untouched"}');
 const before=await db.getAllAsync("SELECT sql FROM sqlite_master ORDER BY name");
 const {createAlertReadStore,pruneAlertReadMarks}=h.load('alert-read-state');
 const traffic=createAlertReadStore('traffic',{clock:()=>at}),weather=createAlertReadStore('weather',{clock:()=>at});
 await Promise.all([traffic.hydrate(),weather.hydrate()]);await traffic.mark([sample]);await weather.mark([{key:'warning',version:'yellow'}]);
 const restart=createAlertReadStore('traffic',{clock:()=>at});await restart.hydrate();assert(restart.getState().marks[sample.key]);assert(!restart.getState().marks.warning);
 assert(!weather.getState().marks[sample.key]);
 assert.deepEqual(await db.getAllAsync("SELECT sql FROM sqlite_master ORDER BY name"),before);
 assert.equal((await db.getFirstAsync('PRAGMA user_version')).user_version, 17);
 assert.equal((await db.getFirstAsync('SELECT payload FROM weather_cache WHERE api_type=?','warnsum')).payload,'{"weather":"untouched"}');
 const many=Object.fromEntries(Array.from({length:400},(_,i)=>['id'+i,{version:'v',readAt:at-i}]));assert.equal(Object.keys(pruneAlertReadMarks(many,at)).length,256);
 assert.deepEqual(pruneAlertReadMarks({old:{version:'v',readAt:at-31*86400000}},at),{});
});

for(const locale of ['zh-HK','en'])test(`Weather uses independent shared read storage: successful viewing, per-warning state, levels, content, restart and cancellation (${locale})`,async()=>{
 const h=ui(locale),now=Date.now();let disk={};
 const readModule=h.load('alert-read-state');
 const options={clock:()=>now,load:async()=>structuredClone(disk),save:async value=>{disk=structuredClone(value);}};
 let reads=readModule.createAlertReadStore('weather',options);await reads.hydrate();readModule.weatherAlertReads=reads;
 const warning={category:'WFIRE',code:'WFIREY',name:locale==='en'?'Fire Danger Warning':'火災危險警告',type:locale==='en'?'Yellow':'黃色',action:'ISSUE',issueTime:now-60000,updateTime:now-30000,expireTime:now+3600000};
 let current=warning,body='Original official bulletin';
 const detail=()=>({category:current.category,subtype:current.code,updateTime:current.updateTime,contents:[body]});
 const set=(warnings=[current],status='active',failure)=>{
  h.weatherSummary={status,warnings,checkedAt:now,failure,refreshing:false,canRefresh:true,refresh(){}};
  h.weatherDetails={details:[detail()],loading:false,now,refresh(){}};
  h.detailsFeed={entries:{[locale]:{snapshot:{verified:true,fetchedAt:now,report:{details:[detail()]}}},[locale==='en'?'zh-HK':'en']:{} }};
 };
 const Link=h.load('components/weather-warning-ui').WeatherWarningLink,Page=h.load('app/weather/warnings').default;
 const versions=h.load('weather-alert-reads');
 set();h.mount(Link,{compact:true});assert(h.tree,'New warning is visible');
 h.nodes().find(n=>n.type==='Pressable').props.onPress();assert.equal(h.pushes.at(-1),'/weather/warnings');
 h.mount(Page);h.render();await new Promise(setImmediate);
 assert(reads.getState().marks[versions.weatherWarningReadIdentity(current).key]);
 h.mount(Link,{compact:true});assert.equal(h.tree,null,'No wrapper or gap after viewing');
 h.mount(Link);assert(h.tree,'Permanent weather-page link still shows all active warnings');
 // A failed/empty detail load is not counted as viewing.
 current={...current,code:'WFIRER',type:locale==='en'?'Red':'紅色',updateTime:warning.updateTime+1000};set();
 h.mount(Link,{compact:true});assert(h.tree,'Upgrade alerts');
 h.weatherDetails={details:[],loading:false,now,refresh(){}};
 h.mount(Page);h.render();assert.notEqual(reads.getState().marks[versions.weatherWarningReadIdentity(current).key]?.version,versions.weatherWarningReadIdentity(current).version);
 set();h.mount(Page);h.render();await new Promise(setImmediate);
 h.mount(Link,{compact:true});assert.equal(h.tree,null);
 current={...warning,updateTime:warning.updateTime+2000};set();h.render();assert(h.tree,'Downgrade alerts');
 h.mount(Page);h.render();await new Promise(setImmediate);
 // A timestamp-only bulletin update keeps the original content read.
 current={...current,updateTime:current.updateTime+1000};set();h.mount(Link,{compact:true});assert.equal(h.tree,null);
 await new Promise(setImmediate);
 body='Materially changed official instructions';current={...current,updateTime:current.updateTime+1000};set();h.render();assert(h.tree,'Changed content alerts');
 h.mount(Page);h.render();await new Promise(setImmediate);
 // Multiple warnings do not share identity or read status.
 const second={...current,category:'WCOLD',code:'WCOLD',name:'Cold Weather Warning',type:undefined};set([current,second]);
 h.mount(Link,{compact:true});assert(h.tree);assert(h.text().includes(second.name));assert(!h.text().includes(current.name));
 set([current]);h.render();assert.equal(h.tree,null);
 reads=readModule.createAlertReadStore('weather',options);await reads.hydrate();readModule.weatherAlertReads=reads;
 h.render();assert.equal(h.tree,null,'Restart keeps read state');
 const saved=JSON.stringify(reads.getState().marks);set([current],'stale','network');h.render();assert.equal(h.tree,null);assert.equal(JSON.stringify(reads.getState().marks),saved,'Network failure never cancels read identity');
 set([],'none');h.render();await Promise.resolve();set();h.render();assert(h.tree,'Cancellation then reissue alerts even with the same reported issue identity');
});
