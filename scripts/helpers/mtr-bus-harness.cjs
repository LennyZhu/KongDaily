const {DatabaseSync}=require('node:sqlite');
const {readFileSync,existsSync,mkdtempSync,rmSync}=require('node:fs');
const {resolve,join,dirname}=require('node:path');
const {tmpdir}=require('node:os');
const ts=require('typescript');
const root=resolve(__dirname,'../..'),compiled=new Map();
function harness({file,version15=false,failAt,foreignKeys=true}={}) {
  const scratch=file?undefined:mkdtempSync(join(tmpdir(),'kongdaily-fb08-'));
  file??=join(scratch,'test.sqlite');
  let db=new DatabaseSync(file),fail=failAt;
  if(version15)db.exec(readFileSync(join(root,'scripts/fixtures/database-v15.sql'),'utf8'));
  db.exec('PRAGMA foreign_keys=' + (foreignKeys ? 'ON' : 'OFF'));
  const requests=[],modules=new Map();
  function adapter() {return {
    async execAsync(sql) {
      if(fail&&sql.includes(fail)){const at=sql.indexOf(fail)+fail.length;db.exec(sql.slice(0,at));fail=undefined;throw Error('Injected migration failure');}
      db.exec(sql);
    },
    async getFirstAsync(sql,...args){return db.prepare(sql).get(...args)??null;},
    async getAllAsync(sql,...args){return db.prepare(sql).all(...args);},
    async runAsync(sql,...args){return db.prepare(sql).run(...args);},
    async closeAsync(){db.close();},
    async withExclusiveTransactionAsync(fn){db.exec('BEGIN IMMEDIATE');try{await fn(adapter());db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}
  };}
  function load(name) {
    if(modules.has(name))return modules.get(name).exports;
    const path=join(root,'src',name+'.ts'); const filename=existsSync(path)?path:path+'x';
    const source=readFileSync(filename,'utf8');
    if(!compiled.has(source))compiled.set(source,ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}}).outputText);
    const mod={exports:{}};modules.set(name,mod);
    new Function('module','exports','require','fetch','__DEV__',compiled.get(source))(mod,mod.exports,id=>{
      if(id==='expo-sqlite')return {openDatabaseAsync:async()=>adapter()};
      if(id.startsWith('@/'))return load(id.slice(2));
      if(id.startsWith('.'))return require(resolve(dirname(filename),id));
      return require(id);
    },(url,options)=>new Promise((resolve,reject)=>requests.push({url,options,resolve:payload=>resolve({ok:true,status:200,text:async()=>JSON.stringify(payload)}),reject})),false);
    return mod.exports;
  }
  function close(){try{db.close();}catch{}if(scratch)rmSync(scratch,{recursive:true,force:true});}
  return {load,requests,file,db,close,root};
}
module.exports={harness};
