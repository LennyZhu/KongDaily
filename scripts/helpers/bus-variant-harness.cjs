const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const ts = require('typescript');
const root = resolve(__dirname, '../..');
const code = new Map();
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function harness(locale = 'zh-HK', actualSequences = false) {
  const modules = new Map(), slotSets = new Map(), used = new Set();
  let slots, cursor, effects = [], dirty = false, tree, props;
  let time = Date.now(), id = 0, timers = new Map();
  const requests = [], favoriteTargets = [], maps = [], sequenceReads = [];
  const pendingSequences = new Map();
  const react = {
    useState(initial) {
      const at = cursor++, owner = slots;
      owner[at] ??= { state: typeof initial === 'function' ? initial() : initial };
      return [owner[at].state, next => { owner[at].state = typeof next === 'function' ? next(owner[at].state) : next; dirty = true; }];
    },
    useRef(current) { return slots[cursor++] ??= { current }; },
    useMemo(fn, deps) {
      const at = cursor++, old = slots[at];
      if (old && deps.length === old.deps.length && deps.every((d,i)=>d===old.deps[i])) return old.value;
      const value = fn(); slots[at] = { deps, value }; return value;
    },
    useEffect(fn, deps) {
      const at = cursor++, old = slots[at], owner = slots;
      if (old && deps.length===old.deps.length && deps.every((d,i)=>d===old.deps[i])) return;
      effects.push(()=> { old?.cleanup?.(); owner[at] = { deps, cleanup: fn() }; });
    },
  };
  react.useCallback = (fn,deps)=>react.useMemo(()=>fn,deps);
  const native = Object.fromEntries(['Modal','View','Pressable','ScrollView','ActivityIndicator'].map(x=>[x,x]));
  Object.assign(native, { StyleSheet:{create:x=>x,hairlineWidth:1},
    AppState:{currentState:'active',addEventListener:()=>({remove(){}})}, Linking:{openURL:async()=>{}} });
  const stubs = {
    react, 'react-native':native,
    '@/database':{getDatabase(){throw new Error('Unexpected database access');}},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
    'expo-router':{useFocusEffect:fn=>react.useEffect(fn,[fn])},
    '@/language':{useLanguage:()=>({copy:load('i18n').messages[locale],locale})},
    '@/home-transit-intent':{useHomeTransitRouter:()=>({push:href=>maps.push(href)})},
    '@/components/ui':Object.fromEntries(['AppText','Screen','EmptyState','Icon'].map(x=>[x,x])),
    '@/components/bus-ui':{BusAction:'BusAction'},
    '@/components/home-transit-save':{HomeTransitPinAction:()=>null,useHomeTransitSave:()=>({enabled:false,busy:false})},
    '@/bus-favorite-hooks':{useBusStopFavorite:visit=>{
      favoriteTargets.push(visit.target);return {saved:visit.target.serviceType==='4',loading:false,onPress(){}};
    }},
    '@/route-stop-recommendation':{useRouteStopRecommendation:()=>({})},
    '@/bus-data':{get BusFeedError(){return load('bus-data').BusFeedError;},
      isBusFeedFresh:(...args)=>load('bus-data').isBusFeedFresh(...args),
      requestBusJson(source,url,signal) {const d=deferred();requests.push({source,url,signal,...d});return d.promise;}},
    '@/bus-stop-data':{
      routeStopMaxAge:86400000,isStopDataFresh:()=>false,
      readRouteStops:async identity=>{sequenceReads.push(identity);return undefined;},
      refreshRouteStops:identity=>{
        const k=load('bus-stops').routeStopKey(identity);
        if(!pendingSequences.has(k))pendingSequences.set(k,deferred());
        return pendingSequences.get(k).promise;
      },
    },
  };
  if (actualSequences === 'realData') delete stubs['@/bus-stop-data'];
  let sequenceState = {};
  function load(name) {
    if(modules.has(name))return modules.get(name).exports;
    const file=join(root,'src',name+'.ts'), path=existsSync(file)?file:file+'x';
    const mod={exports:{}};modules.set(name,mod);
    const text=readFileSync(path,'utf8')+(name==='app/bus/route'?'\nexport { RouteDetails, RouteOption, SelectedStopCard };':'');
    if(!code.has(text))code.set(text,ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022,
      module:ts.ModuleKind.CommonJS,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}}).outputText);
    new Function('module','exports','require','setTimeout','clearTimeout','setInterval','clearInterval','Date',code.get(text))(
      mod,mod.exports,key=>{
        if(key==='@/bus-stop-hooks') {
          const real = actualSequences ? load('bus-stop-hooks') : {useRouteSequences:()=>({sequences:sequenceState,retry(){}})};
          if (actualSequences === 'realData') return real;
          return {...real,useRouteStopNames:()=>({names:allNames,retry(){}})};
        }
        if(key in stubs)return stubs[key];
        if(key.startsWith('@/'))return load(key.slice(2));
        if(key.startsWith('.'))return require(resolve(dirname(path),key));
        return require(key);
      },(fn,delay)=>{timers.set(++id,{fn,at:time+delay});return id;},i=>timers.delete(i),
      ()=>++id,()=>{},class extends Date {static now(){return time;}});
    return mod.exports;
  }
  const allNames = {};
  for(const list of Object.values(require('../../assets/data/nearby-stops.json').stops))
    for(const [id,zh,en]of list)allNames[id]={snapshot:{stop:{name:{zh,en}}}};
  const variant=load('bus-route-variants');
  const evidence=variant.buildBusVariantEvidence(require('../../assets/data/nearby-stop-routes.json'),require('../../assets/data/nearby-stops.json'));
  variant.readBusVariantEvidence=async()=>evidence;
  const routes=load('bus-routes').parseBusCatalogue('kmbLwb',require('../fixtures/bus-route-variants.json').kmbLwb);
  const {routeStopKey}=load('bus-stops');
  for(const [key,data] of evidence)sequenceState[key]={loading:false,snapshot:{stops:data.stops,fetchedAt:time}};
  let component=load('app/bus/route').RouteDetails;
  function call(fn, args, key) {
    used.add(key);if(!slotSets.has(key))slotSets.set(key,[]);
    const before=[slots,cursor];slots=slotSets.get(key);cursor=0;
    const result=fn(args);[slots,cursor]=before;return result;
  }
  function expand(node) {
    if(Array.isArray(node))return node.map(expand);
    if(!node?.props)return node;
    if(node.type?.name==='SelectedStopCard')return {...node,props:{...node.props,
      children:call(node.type,node.props,'selected:'+node.key)}};
    return {...node,props:{...node.props,children:expand(node.props.children)}};
  }
  function render() {
    effects=[];used.clear();
    tree=expand(call(component,props,'root'));
    for(const [key,owner]of slotSets)if(!used.has(key)){owner.forEach(s=>s?.cleanup?.());slotSets.delete(key);}
    effects.forEach(fn=>fn());return tree;
  }
  async function flush() {
    for(let i=0;i<4;i++){if(dirty){dirty=false;render();}await new Promise(setImmediate);}
    if(dirty){dirty=false;render();}return tree;
  }
  function mount(id,boarding={},fromSearch=true) {
    const selected=routes.find(r=>r.id===id);
    props={family:{selected,routes:routes.filter(r=>r.number===selected?.number && r.source===selected?.source)},boarding,fromSearch};
    assert(props.family.selected);render();return flush();
  }
  function scan(n) {return Array.isArray(n)?n.flatMap(scan):n?.props?[n,...scan(n.props.children)]:[];}
  function nodes(n=tree) {return scan(n);}
  const names=(name)=>nodes().filter(n=>n.type?.name===name);
  function selectVariant(id) {
    const disclosure=nodes().find(n=>n.type==='Pressable' && n.props.accessibilityLabel?.startsWith(load('i18n').messages[locale].busDetail.selectVariant));
    assert(disclosure);disclosure.props.onPress();render();
    const key=routeStopKey(variant.busDetailChoices(props.family.routes).find(c=>c.catalogueRoute.id===id).identity);
    const option=names('RouteOption').find(n=>n.props.compact && n.key===key);
    assert(option,id);option.props.onPress();render();
  }
  function direction(value) {
    const choice=names('RouteOption').find(n=>!n.props.compact && JSON.parse(n.key)[2]===value);
    assert(choice);choice.props.onPress();render();
  }
  function close(){slotSets.forEach(owner=>owner.forEach(s=>s?.cleanup?.()));}
  return {mountHook(fn){component=fn;return render();},now:()=>time,
    renderComponent:(fn,args)=>call(fn,args,'extra-component'),load,variant,evidence,routes,mount,render,flush,nodes,names,selectVariant,direction,requests,
    favoriteTargets,maps,pendingSequences,sequenceReads,close,
    get props(){return props;},get tree(){return tree;},get sequences(){return sequenceState;},
    set sequences(value){sequenceState=value;},
    advance(ms){time+=ms;for(const [id,timer]of timers)if(timer.at<=time){timers.delete(id);timer.fn();}return flush();}};
}
module.exports={harness};
