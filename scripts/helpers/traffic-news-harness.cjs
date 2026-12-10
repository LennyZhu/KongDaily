const {readFileSync,existsSync}=require('node:fs');
const {resolve,dirname}=require('node:path');
const ts=require('typescript');
const root=resolve(__dirname,'../..'),compiled=new Map();
function sources(stubs={},runtime={}) {
 const modules=new Map();
 function load(name) {
  if(modules.has(name))return modules.get(name).exports;
  let file=resolve(root,'src',name+'.ts');if(!existsSync(file))file+='x';
  const source=readFileSync(file,'utf8')+(runtime.exports?.[name]?`\nexport { ${runtime.exports[name]} };`:'');
  if(!compiled.has(source))compiled.set(source,ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText);
  const module={exports:{}};modules.set(name,module);
  new Function('module','exports','require','setInterval','clearInterval',compiled.get(source))(module,module.exports,key=>{
   if(Object.hasOwn(stubs,key))return stubs[key];
   if(key==='@/database')return {getDatabase(){throw Error('Unexpected SQLite read');}};
   return key.startsWith('@/')?load(key.slice(2)):key.startsWith('.')?require(resolve(dirname(file),key)):require(key);
  },runtime.setInterval??setInterval,runtime.clearInterval??clearInterval);
  return module.exports;
 }
 return load;
}
const nodes=n=>Array.isArray(n)?n.flatMap(nodes):n?.props?[n,...nodes(n.props.children)]:[];
const text=n=>Array.isArray(n)?n.map(text).join(' '):n?.props?text(n.props.children):typeof n==='string'||typeof n==='number'?String(n):'';
function ui(locale='zh-HK') {
 const slots=new Map(),links=[],pushes=[],marked=[],appListeners=new Set(),weatherRequests=[];let owner,cursor,effects=[],tree,component,props={},focused=true;
 let sample,reference,weatherSummary,weatherDetails,detailsFeed={entries:{'zh-HK':{},en:{}}};
 const react={
  useState(initial){const at=cursor++,owned=owner;owned[at]??={value:typeof initial==='function'?initial():initial};return [owned[at].value,v=>{owned[at].value=typeof v==='function'?v(owned[at].value):v;}];},
  useEffect(fn,deps){const at=cursor++,owned=owner,old=owned[at];if(!old||deps.some((d,i)=>d!==old.deps[i])){effects.push(()=>{old?.cleanup?.();owned[at]={deps,cleanup:fn()};});}},
  useMemo(fn){return fn();},useCallback(fn){return fn;},useSyncExternalStore(_subscribe,get){return get();}
 };
 const stub={react,'react-native':{...Object.fromEntries(['View','TextInput','Pressable'].map(n=>[n,n])),
  FlatList:'FlatList',StyleSheet:{create:s=>s,hairlineWidth:.5},Alert:{alert(){}},Linking:{openURL:async url=>links.push(url)},
  AppState:{currentState:'active',addEventListener(_event,fn){appListeners.add(fn);return {remove:()=>appListeners.delete(fn)};}}},
  'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
  'expo-linear-gradient':{LinearGradient:'LinearGradient'},
  'expo-router':{useRouter:()=>({push:href=>pushes.push(href)}),useFocusEffect:fn=>react.useEffect(()=>focused?fn():undefined,[focused,fn])},
  '@/language':{useLanguage:()=>({locale,copy:load('i18n').messages[locale]})},
  '@/components/ui':{AppText:'AppText',Icon:'Icon',Filters:'Filters',Screen:'Screen'},
  '@/weather-hooks':{useWeatherWarnings:()=>weatherSummary,useWarningDetails:()=>weatherDetails},
  '@/weather-data':{warningDetailsFeed:{getState:()=>detailsFeed,subscribe:()=>()=>{},refresh:async(...args)=>weatherRequests.push(args)}},
  '@/traffic-news-hooks':{useTrafficNews:()=>({...load('traffic-news-store').trafficNewsView(sample),state:sample,focused,refresh:()=>{}})},
  '@/traffic-news-store':undefined,
  '@/nearby-transit-results':{readNearbyNewsReference:()=>reference},
 };
 delete stub['@/traffic-news-store'];
 const load=sources(stub);
 // Keep the real view function, replace only persistence/network effects in UI tests.
 const storeModule=load('traffic-news-store');storeModule.trafficNewsStore.markPresented=items=>marked.push(items);
 function invoke(fn,arg,key){if(!slots.has(key))slots.set(key,[]);const prev=[owner,cursor];owner=slots.get(key);cursor=0;const out=fn(arg);[owner,cursor]=prev;return out;}
 function expand(n,path='root') {
  if(Array.isArray(n))return n.map((item,i)=>expand(item,path+'.'+(item?.key??i)));
  if(!n?.props)return n;
  if(typeof n.type==='function')return expand(invoke(n.type,n.props,path),path+'.out');
  if(n.type==='FlatList')return {...n,props:{...n.props,children:expand([n.props.ListHeaderComponent,...n.props.data.map(item=>n.props.renderItem({item})),!n.props.data.length?n.props.ListEmptyComponent:null,n.props.ListFooterComponent],path+'.list')}};
  return {...n,props:{...n.props,children:expand(n.props.children,path+'.children')}};
 }
 function render(){effects=[];tree=expand(invoke(component,props,'root-component'));effects.forEach(fn=>fn());return tree;}
 return {load,nodes:()=>nodes(tree),text:()=>text(tree),links,pushes,marked,weatherRequests,
  set sample(value){sample=value;},set reference(value){reference=value;},set focused(value){focused=value;},
  set weatherSummary(value){weatherSummary=value;},set weatherDetails(value){weatherDetails=value;},set detailsFeed(value){detailsFeed=value;},
  mount(fn,arg={}){if(component!==fn)slots.clear();component=fn;props=arg;return render();},render,get tree(){return tree;}};
}
module.exports={sources,ui,nodes,text};
