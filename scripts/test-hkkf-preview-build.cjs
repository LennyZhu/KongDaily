const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
test('HKKF offline snapshot reproduces from official source records and retains unresolved rights',()=>{
 const root=join(__dirname,'..');
 execFileSync(process.execPath,[join(__dirname,'build-hkkf-preview.cjs'),'--check'],{cwd:root});
 const data=JSON.parse(readFileSync(join(root,'assets/data/hkkf-preview.json')));
 assert.equal(Object.keys(data.coordinates).length,6); assert.equal(data.sources.length,15);
 assert.match(data.authorization,/UNRESOLVED/); assert.ok(data.sources.every(s=>s.url.startsWith('https://www.hkkfeta.com/opendata/')&&/^[a-f0-9]{64}$/.test(s.sha256)));
});
