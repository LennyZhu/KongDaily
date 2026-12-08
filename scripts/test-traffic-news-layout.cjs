const assert=require('node:assert/strict');
const {test}=require('node:test');
const {execFileSync}=require('node:child_process');
const {readFileSync,existsSync,mkdirSync,readdirSync}=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {createHash}=require('node:crypto');
const {ui,text}=require('./helpers/traffic-news-harness.cjs');
const flatten=v=>Array.isArray(v)?Object.assign({},...v.map(flatten)):v??{};
function prepareYogaBinary(){
 const cpp=join(__dirname,'helpers/home-transit-yoga.cpp'),yoga=join(__dirname,'../node_modules/react-native/ReactCommon/yoga');
 const digest=createHash('sha256').update(readFileSync(cpp)).update(require('react-native/package.json').version).digest('hex').slice(0,16);
 const dir=join(tmpdir(),'kongdaily-fb02-yoga',digest),binary=join(dir,'layout');mkdirSync(dir,{recursive:true});
 const files=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(item=>item.isDirectory()?files(join(dir,item.name)):item.name.endsWith('.cpp')?[join(dir,item.name)]:[]);
 if(!existsSync(binary))execFileSync('/usr/bin/clang++',['-std=c++20','-O1','-I'+yoga,cpp,...files(join(yoga,'yoga')),'-o',binary],{timeout:120000});
 return binary;
}
function records(tree,scale,typography){
 const out=[];
 function visit(n,parent){
  if(Array.isArray(n)){n.forEach(child=>visit(child,parent));return;}if(!n?.props)return;
  const style=flatten(typeof n.props.style==='function'?n.props.style({pressed:false}):n.props.style),rules=[];
  const add=(key,value)=>{if(typeof value==='number')rules.push([key,value]);};
  if(style.flex!==undefined){add('grow',style.flex);add('shrink',1);add('basis',0);}
  add('direction',style.flexDirection==='row'?2:0);if(style.flexWrap==='wrap')add('wrap',1);
  if(style.position==='absolute')add('absolute',1);
  for(const edge of ['top','bottom','left','right'])add(edge,style[edge]);
  for(const [key,prop]of Object.entries({grow:'flexGrow',shrink:'flexShrink',basis:'flexBasis',width:'width',height:'height',minWidth:'minWidth',minHeight:'minHeight',gap:'gap',columnGap:'columnGap',rowGap:'rowGap',padding:'padding',border:'borderWidth'}))add(key,style[prop]);
  if(style.alignItems)add('align',{'flex-start':1,center:2,'flex-end':3,stretch:4}[style.alignItems]);
  if(style.alignSelf)add('self',{'flex-start':1,center:2,'flex-end':3,stretch:4}[style.alignSelf]);
  if(typeof style.maxWidth==='string')add('maxWidth%',parseFloat(style.maxWidth));
  const isText=n.type==='AppText'||n.type==='TextInput',icon=n.type==='Icon';if(icon){add('width',n.props.size);add('height',n.props.size);}
  if(isText)add('lines',n.props.numberOfLines);
  const size=(style.fontSize??typography[n.props.variant??'body']?.fontSize??17)*Math.min(scale,n.props.maxFontSizeMultiplier??scale);
  const natural=isText?[...(n.type==='TextInput'?n.props.placeholder:text(n))].reduce((a,c)=>a+(/\s/u.test(c)?.28:c.charCodeAt(0)>255?1:.54)*size,0):0;
  const index=out.length;out.push({node:n,input:[parent,isText?1:0,natural,size*1.25,rules.length,...rules.flat()].join(' ')});
  if(!isText&&!icon)visit(n.props.children,index);
 }visit(tree,-1);return out;
}
test('FB-13 real alert cards, header shortcut and page pass RN Yoga at 320–430pt and 1–2.5x type',()=>{
 const binary=prepareYogaBinary();
 const scenarios=[];
 for(const locale of ['zh-HK','en']) {
  const h=ui(locale),domain=h.load('traffic-news'),clock={wall:Date.parse('2026-12-08T13:00:00+08:00'),monotonic:0};
  const sample=domain.parseTrafficNews(readFileSync(join(__dirname,'fixtures/traffic-news/official-2026-12-08.xml'),'utf8')).messages[0];
  h.sample={snapshot:{messages:[{...sample,point:{latitude:22.3,longitude:114.2}}],clock},now:clock,marks:{},readReady:true,readFailure:false,loading:false,failure:'failed'};
  const {HomeTrafficNews,TrafficNewsShortcut}=h.load('components/traffic-news-ui');
  for(const [name,fn]of [['home',HomeTrafficNews],['shortcut',TrafficNewsShortcut],['page',h.load('app/traffic-news').default]]){
   const tree=h.mount(fn);
   for(const width of [320,390,430])for(const scale of [1,1.5,2.5])scenarios.push({name:`${locale}/${name}/${width}/${scale}`,width,records:records(tree,scale,h.load('theme').typography)});
  }
 }
 const input=[scenarios.length,...scenarios.flatMap(s=>[`${s.records.length} ${s.width}`,...s.records.map(r=>r.input)])].join('\n')+'\n';
 const lines=execFileSync(binary,[],{input,encoding:'utf8'}).trim().split('\n');
 for(const line of lines){const[s,i,x,y,width,height]=line.split(' ').map(Number),scenario=scenarios[s],node=scenario.records[i].node;
  assert(x>=-.1&&x+width<=scenario.width+.1,scenario.name+': overflow '+text(node));
  if(node.type==='Pressable')assert(height>=43.9,scenario.name+': touch target');
  if(node.type==='AppText')assert.notEqual(node.props.allowFontScaling,false);
 }
 console.log('FB-13 Yoga',scenarios.length,'scenarios PASS; deterministic font metrics, native VoiceOver remains manual.');
});

test('FB-13-FIX2 Home notification bar stays 44–48pt at normal type and grows safely for large type',()=>{
 const binary=prepareYogaBinary();
 const scenarios=[];
 for(const locale of ['zh-HK','en']){
  const h=ui(locale),domain=h.load('traffic-news'),clock={wall:Date.parse('2026-12-08T13:00:00+08:00'),monotonic:0};
  const sample=domain.parseTrafficNews(readFileSync(join(__dirname,'fixtures/traffic-news/official-2026-12-08.xml'),'utf8')).messages[0];
  const copy=h.load('i18n').messages[locale].trafficNews;
  for(const count of [1,2,18])for(const failure of [undefined,'failed']){
   const messages=Array.from({length:count},(_,i)=>({...sample,key:`message:${i}`,version:`fixture:${i}`}));
   h.sample={snapshot:{messages,clock},now:clock,marks:{},readReady:true,readFailure:false,loading:false,failure};
   const tree=h.mount(h.load('components/traffic-news-ui').HomeTrafficNews);
   for(const width of [280,350,390])for(const scale of [1,1.5,2.5])scenarios.push({name:`${locale}/${count}/${failure??'normal'}/${width}/${scale}`,width,scale,copy,count,records:records(tree,scale,h.load('theme').typography)});
  }
 }
 const input=[scenarios.length,...scenarios.flatMap(s=>[`${s.records.length} ${s.width}`,...s.records.map(r=>r.input)])].join('\n')+'\n';
 for(const line of execFileSync(binary,[],{input,encoding:'utf8'}).trim().split('\n')){
  const[s,i,x,y,width,height]=line.split(' ').map(Number),scenario=scenarios[s],r=scenario.records[i];r.box={x,y,width,height};
  assert(x>=-.1&&x+width<=scenario.width+.1,scenario.name+': overflow '+text(r.node));
  if(r.node.type==='Pressable'){
   assert(height>=43.9,scenario.name+': touch target');
   if(scenario.scale===1)assert(height<=48.1,scenario.name+': normal-size notification height');
  }
  if(r.node.type==='AppText'){assert.notEqual(r.node.props.allowFontScaling,false);assert.equal(r.node.props.maxFontSizeMultiplier,undefined);}
 }
 for(const scenario of scenarios){
  const leaves=scenario.records.filter(r=>['AppText','Icon'].includes(r.node.type));
  for(let i=0;i<leaves.length;i++)for(const other of leaves.slice(i+1)){
   const a=leaves[i].box,b=other.box;
   assert(!(Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>.15&&Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>.15),scenario.name+': overlapping text/icons');
  }
  if(scenario.scale===1){
   const title=leaves.find(r=>r.node.props.children===scenario.copy.title).box;
   const count=leaves.find(r=>r.node.props.children===scenario.count).box;
   assert(count.x>=title.x+title.width-.15,scenario.name+': count follows title in the same row');
   assert(Math.min(title.y+title.height,count.y+count.height)>Math.max(title.y,count.y));
  }
 }
 console.log('FB-13-FIX2 Yoga',scenarios.length,'Home scenarios PASS; normal type 44–48pt, large type grows without clipping.');
});

test('Home alert region simultaneously preserves visible gaps, heading alignment, card spacing and non-overlapping 44pt targets',async()=>{
 const binary=prepareYogaBinary(),scenarios=[];
 for(const locale of ['zh-HK','en'])for(const [weather,traffic]of [[false,false],[true,false],[false,true],[true,true]])for(const width of [280,350,390])for(const scale of [1,1.5,2.5])for(const cardCount of [1,4]){
  const h=ui(locale),now=Date.now(),clock={wall:now,monotonic:0},copy=h.load('i18n').messages[locale],theme=h.load('theme');
  const readModule=h.load('alert-read-state');
  const reads=readModule.createAlertReadStore('weather',{load:async()=>({}),save:async()=>{}});await reads.hydrate();readModule.weatherAlertReads=reads;
  const warning={category:'WCOLD',code:'WCOLD',name:'Cold Weather Warning',action:'ISSUE',issueTime:now-60000,updateTime:now-30000};
  h.weatherSummary={status:weather?'active':'none',warnings:weather?[warning]:[],checkedAt:now,refreshing:false,refresh(){}};
  const sample=h.load('traffic-news').parseTrafficNews(readFileSync(join(__dirname,'fixtures/traffic-news/official-2026-12-08.xml'),'utf8')).messages[0];
  h.sample={snapshot:{messages:traffic?[sample]:[],clock},now:clock,marks:{},readReady:true,readFailure:false,loading:false};
  const Region=h.load('components/home-alert-region').HomeAlertRegion,Section=h.load('components/home-ui').HomeSection;
  const root=h.mount(()=>({type:'View',props:{children:[
   // Last HomeHero action and its existing 20pt bottom gutter: check upward target overflow too.
   {type:'Pressable',props:{testID:'preceding-action',style:{height:44}}},
   {type:'View',props:{style:{height:20}}},
   {type:'View',props:{style:{gap:theme.homeLayout.sectionGap},children:[
    {type:Region,props:{children:{type:Section,props:{compactHeader:true,title:copy.home.buses,icon:'bus',action:{label:copy.homeRailway.viewSaved,href:'/saved?category=all'},children:Array.from({length:cardCount},(_,i)=>({type:'Pressable',props:{testID:`transport-card-${i}`,style:{height:i%2?80:64}}}))}}}},
    {type:Section,props:{title:copy.home.shortcuts,icon:'safari',children:{type:'View',props:{style:{height:44}}}}},
   ]}},
  ]}}));
  scenarios.push({name:`${locale}/${weather}/${traffic}/${width}/${scale}/${cardCount}`,h,theme,weather,traffic,width,scale,cardCount,copy,root,records:records(root,scale,theme.typography)});
 }
 function measure(){
  const input=[scenarios.length,...scenarios.flatMap(s=>[`${s.records.length} ${s.width}`,...s.records.map(r=>r.input)])].join('\n')+'\n';
  for(const line of execFileSync(binary,[],{input,encoding:'utf8'}).trim().split('\n')){
   const[s,i,x,y,width,height]=line.split(' ').map(Number);scenarios[s].records[i].box={x,y,width,height};
  }
 }
 measure();
 // Native onLayout reports the real label width. Re-render once as RN does, then measure the actual target.
 for(const s of scenarios){
  const label=s.records.find(r=>r.node.props.onLayout);assert(label);
  label.node.props.onLayout({nativeEvent:{layout:label.box}});s.root=s.h.render();s.records=records(s.root,s.scale,s.theme.typography);
 }
 measure();
 const near=(actual,expected,label)=>assert(Math.abs(actual-expected)<.15,`${label}: ${actual} != ${expected}`);
 for(const s of scenarios){
  for(const r of s.records){
   assert(r.box.x>=-.1&&r.box.x+r.box.width<=s.width+.1,s.name+': overflow');
   const style=flatten(typeof r.node.props.style==='function'?r.node.props.style({pressed:false}):r.node.props.style);
   for(const key of ['margin','marginTop','marginBottom','marginVertical'])assert(!(style[key]<0),s.name+': no negative spacing');
   assert.equal(style.transform,undefined,s.name+': no fixed text offset');
  }
  const modules=s.root.props.children[2];
  const region=s.records.find(r=>r.node===modules.props.children[0]),next=s.records.find(r=>r.node===modules.props.children[1]);
  const title=s.records.find(r=>r.node.type==='AppText'&&r.node.props.children===s.copy.home.buses);
  const section=region.node.props.children[1],header=section.props.children[0],row=header.props.children[0];
  const headerBox=s.records.find(r=>r.node===header).box,rowBox=s.records.find(r=>r.node===row).box;
  const icon=s.records.find(r=>r.node===row.props.children[0].props.children[0]);
  const visual=row.props.children[1],label=s.records.find(r=>r.node===visual.props.children[0]),arrow=s.records.find(r=>r.node===visual.props.children[1]);
  const target=s.records.find(r=>r.node===header.props.children[1]),visualBox=s.records.find(r=>r.node===visual).box;
  const visible=[title,icon,label,arrow],visibleTop=Math.min(...visible.map(r=>r.box.y)),visibleBottom=Math.max(...visible.map(r=>r.box.y+r.box.height));
  const centre=title.box.y+title.box.height/2;
  for(const item of [icon,label,arrow])near(item.box.y+item.box.height/2,centre,s.name+' simultaneous visible centres');
  near(visibleTop,headerBox.y,s.name+' no empty space above visible heading');
  near(visibleBottom,headerBox.y+headerBox.height,s.name+' no empty space below visible heading');
  near(rowBox.height,headerBox.height,s.name+' natural heading height');
  near(target.box.width,visualBox.width,s.name+' measured target width');assert(target.box.width>=43.9&&target.box.height>=43.9,s.name+' 44pt target');
  near(target.box.y+target.box.height/2,centre,s.name+' touch target stays centred without reserving row height');
  assert(target.box.y<=visualBox.y+.1&&target.box.y+target.box.height>=visualBox.y+visualBox.height-.1,s.name+' effective target covers the entire visible action');
  assert(target.box.x>=title.box.x+title.box.width-.1,s.name+' action does not cover heading text');
  const cards=s.records.filter(r=>r.node.props.testID?.startsWith('transport-card-'));
  assert.equal(cards.length,s.cardCount);
  near(cards[0].box.y-visibleBottom,12,s.name+' visible heading bottom to first card is 12pt');
  for(let i=1;i<cards.length;i++)near(cards[i].box.y-cards[i-1].box.y-cards[i-1].box.height,4,s.name+' original inter-card gap');
  assert(target.box.y+target.box.height<=cards[0].box.y+.1,s.name+' target cannot overlap the first ETA card');
  // A real overflowing child is hit-testable by RN Fabric; no clipped hitSlop or offsets.
  for(const n of [region.node,section,header])assert.equal(flatten(n.props.style).overflow,'visible',s.name+' native hit-test ancestors must not clip target');
  assert.equal(visual.props.accessibilityElementsHidden,true);assert.equal(target.node.props.accessibilityRole,'button');assert.equal(target.node.props.accessibilityLabel,s.copy.homeRailway.viewSaved);
  target.node.props.onPressIn();s.h.render();target.node.props.onPressOut();s.h.render();
  near(next.box.y-region.box.y-region.box.height,20,s.name+' unchanged later module gap');
  const traffic=s.records.find(r=>r.node.type==='Pressable'&&r.node.props.accessibilityLabel?.startsWith(s.copy.trafficNews.title));
  const weather=s.records.find(r=>r.node.type==='Pressable'&&r.node.props.accessibilityHint===s.copy.weather.warning.title);
  const previous=s.traffic?traffic:s.weather?weather:s.records.find(r=>r.node.props.testID==='preceding-action');
  assert(target.box.y>=previous.box.y+previous.box.height-.1,s.name+' target cannot cover preceding alert or action');
  if(s.traffic||s.weather)near(visibleTop-previous.box.y-previous.box.height,16,s.name+' alert bottom to actual visible heading is 16pt');
  else near(visibleTop-region.box.y,0,s.name+' no hidden alert space');
  if(s.traffic&&s.scale===1)assert(traffic.box.height>=43.9&&traffic.box.height<=48.1,s.name+' notification remains about 44pt');
  if(s.weather&&s.traffic)near(traffic.box.y-weather.box.y-weather.box.height,8,s.name+' between alerts');
  assert.equal(s.h.weatherRequests.length,0);
 }
 console.log('Home alert region Yoga',scenarios.length,'combinations simultaneously verify 16/12/8/4pt visible gaps, alignment, no placeholders and non-overlapping 44pt targets.');
});
