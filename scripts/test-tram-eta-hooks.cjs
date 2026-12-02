const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
function mount({autoRefresh=true,enabled=true,cached}={}) {
  let slots=[],cursor=0,effects=[],cleanup,dirty=true,mounted=true,active='active',intervals=new Map(),time=0,output;
  const events=new Set(), calls=[];
  const client={peek:()=>cached,setActive(value){this.active=value;},read(target,{signal,force}){
    return new Promise(resolve=>{const call={target,signal,force,resolve};calls.push(call);signal.addEventListener('abort',()=>resolve({clock:clock(),result:{status:'requestFailed',reason:'cancelled',entries:[],receivedAt:time}}),{once:true});});
  }};
  const clock=()=>({wall:1796137940994+time,monotonic:time});
  const react={useRef(value){return slots[cursor++]??={current:value};},useState(initial){const n=cursor++;if(!(n in slots))slots[n]=typeof initial==='function'?initial():initial;
    return [slots[n],value=>{assert.ok(mounted,'No setState after unmount');slots[n]=typeof value==='function'?value(slots[n]):value;dirty=true;}];},
    useCallback(fn,deps){const n=cursor++,old=slots[n];if(old&&deps.every((v,i)=>Object.is(v,old.deps[i])))return old.fn;slots[n]={fn,deps};return fn;}};
  const mocks={react,'expo-router':{useFocusEffect(fn){const n=cursor++,old=slots[n];if(old===fn)return;slots[n]=fn;effects.push(()=>{cleanup?.();cleanup=fn();});}},
    'react-native':{AppState:{get currentState(){return active;},addEventListener(_,fn){events.add(fn);return{remove:()=>events.delete(fn)};}}},
    '@/next-train-time':{nextTrainClock:clock},'@/tram-feature':{tramEtaEnabled:enabled,tramFeatureCapabilities:{automaticEta:autoRefresh}},
    '@/tram-eta':{tramEtaClient:client},'@/tram-eta-client':{tramEtaPolicy:{refreshMs:60_000},currentTramEta:r=>r.result}};
  const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../src/tram-eta-hooks.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const m={exports:{}};
  new Function('exports','require','setInterval','clearInterval',code)(m.exports,id=>mocks[id],fn=>{const k=Symbol();intervals.set(k,fn);return k;},id=>intervals.delete(id));
  let target={key:'hkt:stop:westbound:76W',stopId:99139,locCode:'76W',direction:'westbound'};
  async function render(){for(let i=0;i<10;i++){if(dirty){dirty=false;cursor=0;effects=[];output=m.exports.useTramEta(target,{client,clock});effects.forEach(fn=>fn());}await new Promise(setImmediate);if(!dirty)break;}return output;}
  return{calls,render,get output(){return output;},tick(ms){time+=ms;[...intervals.values()].forEach(fn=>fn());},
    finish(i=0){calls[i].resolve({clock:clock(),result:{status:'noForecast',receivedAt:clock().wall,entries:[]}});},
    background(){active='background';events.forEach(fn=>fn(active));},foreground(){active='active';events.forEach(fn=>fn(active));},
    target(value){target=value;dirty=true;},unmount(){cleanup?.();mounted=false;},intervals};
}
test('manual-only strategy still works when automatic refresh is disabled',async()=>{
  const h=mount({autoRefresh:false});await h.render();assert.equal(h.calls.length,1);assert.equal(h.output.loading,true);h.finish();await h.render();
  h.tick(180_000);await h.render();assert.equal(h.calls.length,1);h.background();await h.render();h.foreground();await h.render();assert.equal(h.calls.length,1);
  h.output.refresh();await h.render();assert.equal(h.calls.length,2);h.unmount();assert.equal(h.calls[1].signal.aborted,true);await new Promise(setImmediate);
});
test('production default refreshes at 60 seconds and coalesces an in-flight pull',async()=>{
  const h=mount({autoRefresh:true});await h.render();h.finish();await h.render();h.tick(59_999);await h.render();assert.equal(h.calls.length,1);
  h.tick(1);await h.render();assert.equal(h.calls.length,2);
  let pullComplete = false;
  const pull = h.output.refresh().then(() => { pullComplete = true; });
  h.tick(90_000);await h.render();assert.equal(h.calls.length,2);
  assert.equal(pullComplete,false);
  h.background();await pull;await h.render();assert.equal(h.calls[1].signal.aborted,true);assert.equal(h.intervals.size,0);h.unmount();
});
test('key change drops old results, cancels old request, and disabled hook cannot subscribe',async()=>{
  const h=mount();await h.render();h.target({key:'hkt:stop:eastbound:75E',stopId:99240,locCode:'75E',direction:'eastbound'});await h.render();
  assert.equal(h.calls[0].signal.aborted,true);assert.equal(h.output.result,undefined);assert.equal(h.calls.length,2);
  h.finish(0);await h.render();assert.equal(h.output.result,undefined);h.finish(1);await h.render();assert.equal(h.output.loading,false);h.unmount();
  const d=mount({enabled:false});await d.render();assert.equal(d.calls.length,0);assert.equal(d.intervals.size,0);d.unmount();
});

test('a pinned Home consumer reuses shared cache, checks on foreground and cancels on unpin', async () => {
  const cached = { status: 'ready', receivedAt: 1796137940994, entries: [{ status: 'due' }] };
  const h = mount({ cached });
  await h.render();
  assert.equal(h.output.result, cached);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].force, false);
  h.finish();
  await h.render();
  h.background();
  assert.equal(h.intervals.size, 0);
  h.tick(61_000);
  assert.equal(h.calls.length, 1);
  h.foreground();
  await h.render();
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].force, false, 'Foreground refresh checks Provider freshness');
  h.finish(1);
  await h.render();
  const pull = h.output.refresh();
  assert.equal(h.calls.length, 3);
  assert.equal(h.calls[2].force, true);
  h.unmount();
  await pull;
  assert.equal(h.calls[2].signal.aborted, true);
  assert.equal(h.intervals.size, 0);
});
