const assert = require('node:assert/strict');
const {test}=require('node:test');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {existsSync,mkdirSync,readFileSync,readdirSync}=require('node:fs');
const {join,resolve}=require('node:path');
const {tmpdir}=require('node:os');
const {harness}=require('./helpers/bus-variant-harness.cjs');
const root=resolve(__dirname,'..');
const cpp=join(__dirname,'helpers/home-transit-yoga.cpp'),yoga=join(root,'node_modules/react-native/ReactCommon/yoga');
const digest=createHash('sha256').update(readFileSync(cpp)).update(require('react-native/package.json').version).digest('hex').slice(0,16);
const dir=join(tmpdir(),'kongdaily-fb02-yoga',digest),binary=join(dir,'layout');
function files(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?files(join(dir,d.name)):d.name.endsWith('.cpp')?[join(dir,d.name)]:[]);}
function flatten(value){return Array.isArray(value)?Object.assign({},...value.map(flatten)):value??{};}
function text(node){return typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';}
function recordsFor(node,scale,typography) {
  const result=[];
  function visit(node,parent) {
    if(Array.isArray(node)){node.forEach(n=>visit(n,parent));return;}
    if(!node?.props)return;
    if(typeof node.type==='function'){visit(node.type(node.props),parent);return;}
    const style=flatten(typeof node.props.style==='function'?node.props.style({pressed:false}):node.props.style);
    const isText=node.type==='AppText',icon=node.type==='Icon',rules=[];
    const add=(k,v)=>{if(typeof v==='number')rules.push([k,v]);};
    if(style.flex!==undefined){add('grow',style.flex);add('shrink',1);add('basis',0);}
    add('direction',style.flexDirection==='row'?2:0);
    if(style.flexWrap==='wrap')add('wrap',1);
    for(const [key,prop] of Object.entries({grow:'flexGrow',shrink:'flexShrink',basis:'flexBasis',width:'width',height:'height',minWidth:'minWidth',minHeight:'minHeight',
      gap:'gap',padding:'padding',border:'borderWidth'}))add(key,style[prop]);
    if(style.alignItems)add('align',{'flex-start':1,center:2,'flex-end':3,stretch:4}[style.alignItems]);
    if(typeof style.maxWidth==='string')add('maxWidth%',parseFloat(style.maxWidth));
    if(icon){add('width',node.props.size);add('height',node.props.size);}
    const size=(typography[node.props.variant??'body']?.fontSize??17)*scale;
    const natural=isText?[...text(node)].reduce((sum,c)=>sum+(/\s/u.test(c)?0.28:c.charCodeAt(0)>255?1:0.54)*size,0):0;
    const index=result.length;
    result.push({node,parent,leaf:isText||icon,input:[parent,isText?1:0,natural,size*1.25,rules.length,...rules.flat()].join(' ')});
    if(!isText&&!icon)visit(node.props.children,index);
  }
  visit(node,-1);return result;
}
test('FB-06D actual expanded selectors pass RN Yoga at 320–430pt and 1–2.5x text',async t=>{
  mkdirSync(dir,{recursive:true});
  if(!existsSync(binary))execFileSync('/usr/bin/clang++',['-std=c++20','-O1','-I'+yoga,cpp,...files(join(yoga,'yoga')),'-o',binary],{timeout:120000});
  const scenarios=[];
  for(const locale of ['zh-HK','en']) {
    const h=harness(locale);t.after(h.close);
    await h.mount('KMB-LWB:A34:O:4');
    const copy=h.load('i18n').messages[locale].busDetail;
    const disclosure=h.nodes().find(n=>n.props.accessibilityLabel?.startsWith(copy.selectVariant));
    disclosure.props.onPress();h.render();
    const directions=h.nodes().find(n=>n.props.accessibilityRole==='radiogroup' && n.props.accessibilityLabel===copy.directions);
    const variants=h.nodes().find(n=>n.type==='View' && n.props.children?.some?.(c=>c?.props?.accessibilityLabel===disclosure.props.accessibilityLabel));
    assert(directions&&variants);
    assert(h.names('RouteOption').filter(n=>n.props.compact).every(n=>n.props.label && n.type(n.props).props.accessibilityState.checked===n.props.selected));
    for(const width of [320,375,430])for(const scale of [1,1.5,2.5]) {
      const tree={type:'View',props:{style:{gap:8},children:[directions,variants]}};
      scenarios.push({name:locale+'/'+width+'/'+scale,width,records:recordsFor(tree,scale,h.load('theme').typography)});
    }
  }
  const input=[scenarios.length,...scenarios.flatMap(s=>[s.records.length+' '+s.width,...s.records.map(r=>r.input)])].join('\n')+'\n';
  const output=execFileSync(binary,[],{input,encoding:'utf8'}).trim().split('\n');
  for(const line of output) {
    const [s,i,x,y,width,height]=line.split(' ').map(Number),scenario=scenarios[s],record=scenario.records[i];
    record.box={x,y,width,height};
    assert(x>=-0.1&&x+width<=scenario.width+0.1,scenario.name+': horizontal overflow '+text(record.node));
    if(record.node.type==='Pressable')assert(height>=44-0.1,scenario.name+': minimum touch height');
    if(record.node.type==='AppText') {
      assert.equal(record.node.props.adjustsFontSizeToFit,undefined);
      assert.equal(record.node.props.numberOfLines,undefined);
      assert.notEqual(record.node.props.allowFontScaling,false);
    }
  }
  for(const scenario of scenarios) {
    const leaves=scenario.records.filter(r=>r.leaf);
    for(let i=0;i<leaves.length;i++)for(const b of leaves.slice(i+1)) {
      const a=leaves[i].box,box=b.box;
      assert(!(Math.min(a.x+a.width,box.x+box.width)-Math.max(a.x,box.x)>0.15 &&
        Math.min(a.y+a.height,box.y+box.height)-Math.max(a.y,box.y)>0.15),scenario.name+': overlapping text/icons');
    }
  }
  console.log('FB-06D Yoga selectors',scenarios.length,'passed; deterministic text metrics, not iOS font measurements.');
});

test('FB-12 timetable/map actions and actual bilingual sheet fit narrow screens with 1–2.5x text',async t=>{
  assert(existsSync(binary),'The existing selector test prepares the installed Yoga binary');
  const scenarios=[];
  for(const locale of ['zh-HK','en'])for(const number of ['258P','B15']) {
    const h=harness(locale);t.after(h.close);
    await h.advance(Date.parse('2026-12-08T12:00:00+08:00')-Date.now());
    if(number==='B15') {
      const raw=require('../assets/data/bus-service-mapping.json').citybus.find(r=>r.number==='B15');
      h.routes.push(...h.load('bus-routes').parseBusCatalogue('citybus',{data:[{co:'CTB',route:'B15',orig_tc:raw.catalogue[0],orig_en:raw.catalogue[1],dest_tc:raw.catalogue[2],dest_en:raw.catalogue[3]}]}));
    } else {
    const row=require('../assets/data/nearby-stop-routes.json').sources.kmbLwb.routes.find(r=>r[0]==='258P'&&r[1]==='O'&&r[2]==='1');
    h.routes.push({source:'kmbLwb',id:'KMB-LWB:258P:O:1',number:'258P',direction:'outbound',serviceType:'1',origin:{zh:row[6]??'',en:row[7]??''},destination:{zh:row[3],en:row[4]}});
    }
    await h.mount(number==='B15'?'CTB:B15':'KMB-LWB:258P:O:1',{direction:'outbound'});const copy=h.load('i18n').messages[locale];
    const button=h.nodes().find(n=>n.props.accessibilityLabel===copy.busTimetable.title);
    assert(button);const actions=h.nodes().find(n=>n.type==='View'&&n.props.children?.includes?.(button));
    const heading=h.nodes().find(n=>n.type==='View'&&n.props.children?.includes?.(actions));
    const buttons=h.nodes(heading).filter(n=>n.type==='Pressable');assert.deepEqual(buttons.map(n=>n.props.accessibilityLabel),[copy.busTimetable.title,copy.busMap.open]);
    button.props.onPress();h.render();const sheet=h.names('BusTimetableSheet')[0];assert(sheet);
    const body=h.renderComponent(sheet.type,sheet.props);
    assert(!h.nodes(body).some(n=>[copy.busTimetable.next,copy.busTimetable.previous].includes(n.props.accessibilityLabel)));
    for(const width of [320,375,430])for(const scale of [1,1.5,2.5])for(const [name,tree]of [['heading',heading],['sheet',body]])scenarios.push({name:`${number}/${locale}/${width}/${scale}/${name}`,width,records:recordsFor(tree,scale,h.load('theme').typography)});
  }
  const input=[scenarios.length,...scenarios.flatMap(s=>[s.records.length+' '+s.width,...s.records.map(r=>r.input)])].join('\n')+'\n';
  const output=execFileSync(binary,[],{input,encoding:'utf8'}).trim().split('\n');
  for(const line of output){const[s,i,x,y,width,height]=line.split(' ').map(Number),scenario=scenarios[s],r=scenario.records[i];assert(x>=-.1&&x+width<=scenario.width+.1,scenario.name+': overflow '+text(r.node));if(r.node.type==='Pressable')assert(height>=43.9,scenario.name+': touch height');if(r.node.type==='AppText'){assert.equal(r.node.props.numberOfLines,undefined);assert.notEqual(r.node.props.allowFontScaling,false);}}
  console.log('FB-12 Yoga timetable',scenarios.length,'scenarios passed; deterministic text metrics, not native font measurements.');
});
