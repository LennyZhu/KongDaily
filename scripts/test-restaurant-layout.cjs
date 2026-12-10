const assert=require('node:assert/strict');
const {test}=require('node:test');
const {DatabaseSync}=require('node:sqlite');
const {readFileSync,readdirSync,existsSync,mkdirSync}=require('node:fs');
const {execFileSync}=require('node:child_process');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {createHash}=require('node:crypto');
const {sources,text}=require('./helpers/traffic-news-harness.cjs');
const metadata=require('../assets/data/fehd-restaurants-manifest.json');
const flatten=v=>Array.isArray(v)?Object.assign({},...v.map(flatten)):v??{};
function binary(){
 const cpp=join(__dirname,'helpers/home-transit-yoga.cpp'),yoga=join(__dirname,'../node_modules/react-native/ReactCommon/yoga');
 const hash=createHash('sha256').update(readFileSync(cpp)).update(require('react-native/package.json').version).digest('hex').slice(0,16);
 const directory=join(tmpdir(),'kongdaily-fb02-yoga',hash),file=join(directory,'layout');mkdirSync(directory,{recursive:true});
 const files=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):e.name.endsWith('.cpp')?[join(dir,e.name)]:[]);
 if(!existsSync(file))execFileSync('/usr/bin/clang++',['-std=c++20','-O1','-I'+yoga,cpp,...files(join(yoga,'yoga')),'-o',file],{timeout:120000});
 return file;
}
function environment(locale,scale,sourceExpanded){
 const react={useState:v=>[v===false&&sourceExpanded?true:typeof v==='function'?v():v,()=>{}],useRef:v=>({current:v}),useEffect(){},useCallback:f=>f,useMemo:f=>f(),useSyncExternalStore:(_s,get)=>get()};
 const visuals=Object.fromEntries(['toilets','pets','parks','restaurants'].map(key=>[key,{icon:'fork.knife',surface:'#E6F3F1',color:'#246F69'}]));
 const load=sources({react,'react-native':{...Object.fromEntries(['View','ScrollView','Pressable','ActivityIndicator'].map(n=>[n,n])),StyleSheet:{create:s=>s,hairlineWidth:.5},useWindowDimensions:()=>({width:390,height:844,fontScale:scale})},
  'expo-router':{},'react-native-safe-area-context':{},'@/components/tab-swipe':{},'@/components/nearby-search-sheet':{},
  '@/nearby-bus-location':{},
  '@/components/ui':{AppText:'AppText',Icon:'Icon',Filters:'Filters'},'@/components/nearby-facilities-map':{facilityVisuals:visuals},
  '@/facility-favorite-hooks':{useFacilityFavorite:facility=>({facility,busy:false,saved:false,onPress(){}})},
  '@/language':{useLanguage:()=>({locale,copy:load('i18n').messages[locale]})},
 },{exports:{'app/(tabs)/nearby':'FacilityListRow'}});
 function expand(n){if(Array.isArray(n))return n.map(expand);if(!n?.props)return n;if(n.type===require('react').Fragment)return expand(n.props.children);if(typeof n.type==='function')return expand(n.type(n.props));return {...n,props:{...n.props,children:expand(n.props.children)}};}
 return {load,expand};
}
function records(tree,scale,typography){
 const output=[];
 function visit(n,parent){
  if(Array.isArray(n)){n.forEach(c=>visit(c,parent));return;}if(!n?.props)return;
  const s=flatten(typeof n.props.style==='function'?n.props.style({pressed:false}):n.props.style),rules=[];
  const add=(k,v)=>{if(typeof v==='number')rules.push([k,v]);};
  if(s.flex!==undefined){add('grow',s.flex);add('shrink',1);add('basis',0);}
  if(n.type==='ScrollView'){add('grow',1);add('shrink',1);}
  add('direction',s.flexDirection==='row'?2:0);if(s.flexWrap==='wrap')add('wrap',1);
  for(const [key,prop]of Object.entries({grow:'flexGrow',shrink:'flexShrink',basis:'flexBasis',width:'width',height:'height',minHeight:'minHeight',minWidth:'minWidth',maxHeight:'maxHeight',maxWidth:'maxWidth',gap:'gap',rowGap:'rowGap',columnGap:'columnGap',border:'borderWidth'}))add(key,s[prop]);
  add('align',{'flex-start':1,center:2,'flex-end':3,stretch:4}[s.alignItems]);add('self',{center:2,stretch:4}[s.alignSelf]);
  add('justify',{'flex-start':0,center:1,'flex-end':2,'space-between':3}[s.justifyContent]);
  if(typeof s.maxWidth==='string')add('maxWidth%',parseFloat(s.maxWidth));
  add('paddingStart',s.paddingLeft??s.paddingHorizontal??s.padding);add('paddingEnd',s.paddingRight??s.paddingHorizontal??s.padding);
  add('paddingTop',s.paddingTop??s.paddingVertical??s.padding);add('paddingBottom',s.paddingBottom??s.paddingVertical??s.padding);
  add('marginStart',s.marginHorizontal);add('marginEnd',s.marginHorizontal);
  const isText=n.type==='AppText';if(isText)add('lines',n.props.numberOfLines);
  if(n.type==='Icon'){add('width',n.props.size??22);add('height',n.props.size??22);}
  const size=(s.fontSize??typography[n.props.variant??'body']?.fontSize??17)*Math.min(scale,n.props.maxFontSizeMultiplier??scale);
  const natural=isText?[...text(n)].reduce((sum,c)=>sum+(/\s/u.test(c)?.28:c.charCodeAt(0)>255?1:.54)*size,0):0;
  const index=output.length;output.push({node:n,input:[parent,isText?1:0,natural,size*1.25,rules.length,...rules.flat()].join(' ')});
  if(!isText&&n.type!=='Icon')visit(n.props.children,index);
 }visit(tree,-1);return output;
}
test('FB-14 actual restaurant rows and scrollable detail cards fit bilingual long official names at 320–430pt and 1–2.5x type',()=>{
 const db=new DatabaseSync(join(__dirname,'../assets/data/fehd-restaurants.db'),{readOnly:true});
 const rows=db.prepare('SELECT payload FROM restaurants WHERE latitude IS NOT NULL ORDER BY length(payload) DESC LIMIT 1').all()
  .concat(db.prepare('SELECT payload FROM restaurants WHERE latitude IS NOT NULL ORDER BY id LIMIT 1').all());db.close();
 const scenarios=[];
 for(const locale of ['zh-HK','en'])for(const width of [320,390,430])for(const scale of [1,1.5,2.5])for(const {payload}of rows)for(const sourceExpanded of [false,true]){
  const h=environment(locale,scale,sourceExpanded),r=JSON.parse(payload),facility={...r,source:metadata.source,category:'restaurants',sourceUrl:metadata.datasetUrl,updatedAt:metadata.snapshotDate,
    sourceName:{'zh-HK':'食物環境衞生署／空間數據共享平台',en:'FEHD / CSDI Portal'},coordinateUpdatedAt:metadata.spatialRevisionDate,typeName:metadata.typeLabels[r.officialType]};
  const {FacilityListRow}=h.load('app/(tabs)/nearby'),{FacilitySelectionCard,FacilitySummary}=h.load('components/facility-selection-card');
  const copy=h.load('i18n').messages[locale].nearby;
  const item={id:facility.officialId,facility,distance:835};
  for(const kind of ['collapsed','expanded','map','standalone']){
   const content=kind==='map'?{type:FacilitySelectionCard,props:{selected:item,items:[item],distance:835,onSelect(){},onClose(){}}}
     :kind==='standalone'?{type:FacilitySummary,props:{facility,onClose(){}}}
     :{type:'View',props:{style:{paddingHorizontal:20},children:{type:FacilityListRow,props:{item,expanded:kind==='expanded',onPress(){}}}}};
   const tree=h.expand({type:'View',props:{children:content}});
   const measured=records(tree,scale,h.load('theme').typography);
   if(kind!=='collapsed'){
    const labelIndex=measured.findIndex(r=>r.node.type==='AppText'&&text(r.node)===copy.restaurantSourceInformation);
    const favoriteIndex=measured.findIndex(r=>r.node.props.accessibilityLabel===copy.facilityFavorites.add);
    const directionsIndex=measured.findIndex(r=>r.node.props.accessibilityLabel===copy.navigation.directions);
    assert(labelIndex>=0&&favoriteIndex>=0&&directionsIndex>=0);
    if(kind==='expanded')assert(labelIndex<favoriteIndex&&favoriteIndex<directionsIndex);
    else assert(favoriteIndex<labelIndex&&directionsIndex<labelIndex);
    for(const value of [copy.restaurantNotice,copy.restaurantLicence(r.officialId,r.licenceExpiry),copy.snapshotDate(metadata.snapshotDate),
      copy.restaurantCoordinateDate(metadata.spatialRevisionDate),copy.openOfficialSource('FEHD')]){
     assert.equal(measured.some(r=>r.node.type==='AppText'&&text(r.node)===value),sourceExpanded);
    }
    assert(!measured.some(r=>r.node.props.accessibilityLabel?.startsWith(copy.callRestaurant(''))));
   }
   if(kind==='expanded'||kind==='collapsed'){
    const distance=copy.restaurantDistance(h.load('i18n').messages[locale].nearbyBus.metres(835));
    assert(measured.some(r=>r.node.type==='AppText'&&text(r.node)===distance
      && r.node.props.accessibilityLabel?.includes('835')));
    assert(!measured.some(r=>r.node.type==='AppText'&&text(r.node)===copy.straightLineDistance));
   }
   scenarios.push({name:`${locale}/${width}/${scale}/${facility.officialId}/${kind}/${sourceExpanded}`,width,records:measured,
    compact:kind==='expanded',scale,actionLabels:[copy.restaurantSourceInformation,copy.facilityFavorites.add,copy.navigation.directions],actions:[]});
  }
 }
 const input=[scenarios.length,...scenarios.flatMap(s=>[`${s.records.length} ${s.width}`,...s.records.map(r=>r.input)])].join('\n')+'\n';
 for(const line of execFileSync(binary(),[],{input,encoding:'utf8'}).trim().split('\n')){
  const [i,j,x,y,width,height]=line.split(' ').map(Number),s=scenarios[i],node=s.records[j].node;
  assert(x>=-.1&&x+width<=s.width+.1,`${s.name}: ${String(node.type)} ${x}/${width}: horizontal overflow: ${text(node).slice(0,60)}`);
  if(node.type==='Pressable')assert(height>=43.9,s.name+': 44pt target');
  if(s.compact&&node.type==='Pressable'&&s.actionLabels.includes(node.props.accessibilityLabel)){
   assert(width>=43.9,s.name+': action width');s.actions.push({x,y,width,height});
  }
  if(node.type==='AppText')assert.notEqual(node.props.allowFontScaling,false,s.name+': Dynamic Type stays enabled');
 }
 for(const s of scenarios.filter(s=>s.compact)){
  const [source,favorite,directions]=s.actions;
  assert.equal(s.actions.length,3);
  for(const [index,a] of s.actions.entries())for(const b of s.actions.slice(index+1)){
   assert(a.x+a.width<=b.x+.1||b.x+b.width<=a.x+.1||a.y+a.height<=b.y+.1||b.y+b.height<=a.y+.1,s.name+': actions overlap');
  }
  if(s.scale===1){
   assert(source.x<favorite.x&&favorite.x<directions.x,s.name+': source on left, actions on right');
   assert([favorite,directions].every(a=>Math.abs(a.y-source.y)<.1&&Math.abs(a.height-source.height)<.1),s.name+': one aligned row');
   assert(Math.abs(source.height-44)<.1,s.name+': compact 44pt row');
  }
 }
 console.log('FB-14 RN Yoga:',scenarios.length,'actual card/row scenarios PASS; font metrics are deterministic, native VoiceOver remains manual.');
});

test('FB-14-FIX5 an expanded restaurant row without verified coordinates keeps information and favorite only',()=>{
 const db=new DatabaseSync(join(__dirname,'../assets/data/fehd-restaurants.db'),{readOnly:true});
 const row=JSON.parse(db.prepare('SELECT payload FROM restaurants WHERE latitude IS NULL LIMIT 1').get().payload);db.close();
 for(const locale of ['zh-HK','en']){
  const h=environment(locale,1,false), copy=h.load('i18n').messages[locale].nearby;
  const facility={...row,source:metadata.source,category:'restaurants',sourceUrl:metadata.datasetUrl};
  const {FacilityListRow}=h.load('app/(tabs)/nearby');
  const tree=h.expand({type:FacilityListRow,props:{item:{facility,distance:16},expanded:true,onPress(){}}});
  const elements=records(tree,1,h.load('theme').typography).map(r=>r.node);
  const labels=elements.map(node=>node.props.accessibilityLabel);
  assert(labels.includes(copy.restaurantSourceInformation)&&labels.includes(copy.facilityFavorites.add));
  assert(!labels.includes(copy.navigation.directions));
  assert(!elements.some(node=>node.type==='AppText'&&text(node).includes('16')));
 }
});
