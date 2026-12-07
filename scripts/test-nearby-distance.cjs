const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const ts=require('typescript');
const {harness}=require('./helpers/mtr-bus-harness.cjs');
function loadSlider(h) {
 const file=resolve(__dirname,'../src/components/nearby-distance-slider.tsx');
 const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const mod={exports:{}};
 new Function('module','exports','require',code)(mod,mod.exports,id=>id==='react'?{useRef:current=>({current})}:id==='react-native'?{View:'View',StyleSheet:{create:x=>x}}:id==='@/theme'?{colors:{primary:'#007',border:'#999'},touchTarget:44}:id.startsWith('@/')?h.load(id.slice(2)):require(id));
 return mod.exports.NearbyDistanceSlider;
}
test('FB-09 distance domain, 50m slider gestures and VoiceOver boundaries',t=>{
 const h=harness();t.after(h.close);const d=h.load('nearby-distance');
 assert.equal(d.nearbyDefaultDistance,200);assert.deepEqual(d.nearbyDistancePresets,[200,400,800,1500]);
 for(const n of [0,50,200,400,800,1500,2950,3000])assert(d.validNearbyDistance(n));
 for(const n of [-1,3001,NaN,Infinity])assert(!d.validNearbyDistance(n));
 assert.equal(d.customNearbyDistance(76),100);assert.equal(d.customNearbyDistance(-50),0);assert.equal(d.customNearbyDistance(4000),3000);
 const Slider=loadSlider(h);const values=[];
 const props=Slider({value:0,onChange:n=>values.push(n),label:'Custom',valueText:'0 m'}).props;
 assert.equal(props.accessibilityRole,'adjustable');assert.equal(props.accessibilityValue.min,0);assert.equal(props.accessibilityValue.max,3000);
 props.onLayout({nativeEvent:{layout:{width:300}}});
 for(const x of [-10,0,7.6,300,500])props.onResponderMove({nativeEvent:{locationX:x}});
 assert.deepEqual(values,[0,0,100,3000,3000]);
 props.onAccessibilityAction({nativeEvent:{actionName:'decrement'}});assert.equal(values.at(-1),0);
 props.onAccessibilityAction({nativeEvent:{actionName:'increment'}});assert.equal(values.at(-1),50);
 Slider({value:3000,onChange:n=>values.push(n),label:'Custom',valueText:'3 km'}).props.onAccessibilityAction({nativeEvent:{actionName:'increment'}});
 assert.equal(values.at(-1),3000);
});
test('FB-09 actual SQLite inclusive 0/3000m bounds and cache key isolation',async t=>{
 const h=harness();t.after(h.close);await h.load('database').getDatabase();
 const b=h.load('nearby-bus-data');const c={latitude:22.3,longitude:114.1};
 const delta=metres=>metres/6371008.8*180/Math.PI;
 for(const [id,metres] of [['same',0],['inside',2999.99],['outside',3000.01]])h.db.prepare('INSERT INTO nearby_bus_stops VALUES(?,?,?,?,?,?,?,?)').run('mtrBus',id,id,id,'','',c.latitude+delta(metres),c.longitude);
 assert.deepEqual((await b.readNearbyBusStops(c,0)).map(r=>r.stop_id),['same']);
 assert.deepEqual((await b.readNearbyBusStops(c,3000)).map(r=>r.stop_id),['same','inside']);
 assert.deepEqual(await b.readNearbyBusStops(c,3001),[]);
 const r=h.load('nearby-transit-results');const base={reference:{kind:'current',point:c,locatedAt:Date.now()},mode:'all',view:'routes'};
 const keys=[0,200,400,800,1500,3000].map(radius=>r.nearbyQueryKey({...base,radius}));assert.equal(new Set(keys).size,6);
});
