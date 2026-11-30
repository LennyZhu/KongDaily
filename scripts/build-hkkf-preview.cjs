// Offline, deterministic developer tool. Does not grant distribution permission.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const root = path.join(__dirname, '..');
const modules = new Map();
function load(name) {
 if(modules.has(name)) return modules.get(name);
 const module={exports:{}};
 const code=ts.transpileModule(fs.readFileSync(path.join(root,'src',name+'.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 new Function('module','exports','require',code)(module,module.exports,id=>id.startsWith('@/')?load(id.slice(2)):require(id)); modules.set(name,module.exports); return module.exports;
}
const data=load('hkkf-data'); const {parseHkkfTimetable}=load('hkkf-timetable');
const sources=[]; const read=(name,url)=>{const raw=fs.readFileSync(path.join(__dirname,'fixtures/hkkf-source',name+'.body')); sources.push({url,sha256:crypto.createHash('sha256').update(raw).digest('hex')});return raw.toString('utf8');};
const routes=data.hkkfEnvelope(read('routes','https://www.hkkfeta.com/opendata/route/'),'Route',data.parseHkkfRoutes).data;
const {matchHkkfRoutes}=load('hkkf-search');
for(const [a,b] of [['榕树湾','榕樹灣'],['索罟湾','索罟灣'],['中环','中環'],['喜灵洲','喜靈洲'],['榕樹湾','榕樹灣']]) {
 const ids=q=>JSON.stringify(matchHkkfRoutes(routes,q).map(r=>r.routeId));
 if(ids(a)!==ids(b)||ids(a)==='[]') throw Error('Search mismatch');
}
for(const q of ['坪洲','Central','Peng Chau']) if(!matchHkkfRoutes(routes,q).length) throw Error('Search coverage');
// No invented island alias: the published route/pier records do not name Lamma Island.
if(matchHkkfRoutes(routes,'南丫岛').length) throw Error('Unexpected undocumented alias');
const coordinates={};
for(let id=1;id<=6;id++) {const pier=data.hkkfEnvelope(read('pier-'+id,`https://www.hkkfeta.com/opendata/pier/${id}`),'Pier',p=>data.parseHkkfPier(p,id)).data; coordinates[pier.pierId]={latitude:pier.coordinate.latitude,longitude:pier.coordinate.longitude};}
let count=0;const identities=new Set();
const timetables = {};
for(let id=1;id<=4;id++) for(const bound of ['inbound','outbound']) {
 const table=parseHkkfTimetable(read(`timetable-${id}-${bound}`,`https://www.hkkfeta.com/opendata/time_table/${id}/${bound}`),id,bound);
 const key=table.direction.routeId+':'+bound;if(identities.has(key)) throw Error('Duplicate direction');identities.add(key);
 timetables[key] = table;
 for(const pier of [table.direction.originPierId,table.direction.destinationPierId]) if(!coordinates[pier]) throw Error('Missing pier');
 if(table.entries.some(e=>e.rule==='unverified'||e.dayOffset===undefined)) throw Error('Unverified service condition'); count+=table.entries.length;
}
if(routes.length!==4||identities.size!==8||count!==324) throw Error('Coverage changed: review evidence before rebuilding');
const output=JSON.stringify({version:'hkkf-preview-2026-11-30',capturedOn:'2026-11-30',provider:'Hong Kong & Kowloon Ferry Limited',dataset:data.hkkfSource.dataset,terms:['https://data.gov.hk/en/terms-and-conditions',data.hkkfSource.terms],authorization:'UNRESOLVED: no operator written authorization recorded. User approved production enablement on 2026-11-30; this decision is not operator authorization.',sources,coordinates,timetables},null,2)+'\n';
const destination=path.join(root,'assets/data/hkkf-preview.json');
if(process.argv.includes('--check')) {if(fs.readFileSync(destination,'utf8')!==output) throw Error('Generated snapshot drift');} else fs.writeFileSync(destination,output);
console.log('PASS: 4 routes, 6 piers, 8 directions, 324 departures; deterministic source hashes');
