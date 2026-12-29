// Fixed command for a single PM2 fork process. All persistent paths are external.
import {spawn} from "node:child_process";
import {readFileSync,statSync} from "node:fs";
import {setTimeout as wait} from "node:timers/promises";
import {realpathSync,existsSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import Database from "better-sqlite3";
import {runtime,atomic} from "./runtime-release.js";
import {trustRoots} from "./signed-release.js";
import {pathToFileURL} from 'node:url';
import {financialBarrier,technicalBarrier} from "./runtime-finance.js";
import {probeRelease} from "./release-health.js";
const {BC_RUNTIME_ROOT:root,DB_FILE:file,DOTENV_CONFIG_PATH:config,PORT}=process.env;
if(!process.getuid()||![root,file,config].every(p=>p&&isAbsolute(p)&&realpathSync(p)===p)||
   [file,config].some(p=>p.startsWith(root+"/"))||trustRoots().length<2||!Number.isInteger(Number(PORT))||Number(PORT)<1024||Number(PORT)>65535) throw Error("Missing isolated runtime configuration");
const db=new Database(file,{fileMustExist:true});
const control=runtime(root,db,trustRoots());
// One controller per shop even if two different runtime roots are supplied.
const lock=new Database(file+'.supervisor-lock',{timeout:0});
lock.exec('BEGIN IMMEDIATE');
const previousWriter=new Database(file+'.worker-lock',{timeout:0});
previousWriter.exec('BEGIN IMMEDIATE');previousWriter.close();
db.pragma('synchronous=FULL');
const requireOK=ok=>{if(!ok)throw Error('Runtime held for reconciliation')};
const load=name=>JSON.parse(readFileSync(join(root,name+'.json'),'utf8'));
const store=a=>atomic(root,'activation.json',a);
const alive=p=>p&&p.exitCode===null&&!p.signalCode&&p.connected;
let context;
function compatibleSlot(cwd){
  // In this bridge release the entire safety protocol must match the fixed supervisor.
  for(const f of ['runtime-supervisor.mjs','runtime-gate.js','runtime-finance.js','runtime-release.js']){
    requireOK(readFileSync(join(cwd,'server',f)).equals(readFileSync(new URL('./'+f,import.meta.url))));
  }
}
async function policy(cwd,id){
  compatibleSlot(cwd);
  const path=join(cwd,'server/plus/dispatch.js');
  if(id==='Bancarella'){requireOK(!existsSync(path));return {slot:cwd,root}}
  requireOK(['Bancarella Plus','Bancarella Plus Master'].includes(id));
  const {auditHistory:audit}=await import(pathToFileURL(path));
  requireOK(typeof audit==='function');
  return {slot:cwd,root,audit};
}
let opened=false;
let child,closing=false,authorized=false,boot,sequence,edition,waiting;
const exit=p=>new Promise(resolve=>{
  if(p.exitCode!==null||p.signalCode)return resolve();
  p.once('exit',resolve);
});
function answer(kind,command){
  const p=child;
  return new Promise((ok,fail)=>{
    requireOK(!waiting&&alive(p)&&!closing);
    const done=value=>{
      clearTimeout(t);p.off('message',message);p.off('exit',lost);p.off('disconnect',lost);
      waiting=null;value?ok():fail(Error('Worker handshake failed'));
    };
    const lost=()=>done(false);
    const message=m=>{
      if(!alive(p)||p!==child||m?.kind!==kind||m.sequence!==sequence||m.pid!==p.pid||
         typeof m.boot!=='string'||!m.boot||m.edition!==edition||(boot&&m.boot!==boot))return lost();
      boot=m.boot;done(true);
    };
    const t=setTimeout(lost,30000);
    waiting=lost;p.once('message',message);p.once('exit',lost);p.once('disconnect',lost);
    if(command)p.send({kind:command,boot,sequence,pid:p.pid},err=>{if(err&&waiting===lost)lost()});
  });
}
async function stop(){
  const p=child;if(!p)return;
  if(authorized){
    requireOK(alive(p));
    await answer('DRAINED','DRAIN');
  }
  if(p.exitCode===null&&!p.signalCode){
    const ended=exit(p);p.kill('SIGTERM');
    await Promise.race([ended,wait(15000,null,{ref:false}).then(()=>{throw Error('Writer still running')})]);
  }
  const wasOpen=authorized;
  if(wasOpen){store({stage:'QUIET',sequence});authorized=false;opened=false}
  child=null;boot=null;
  if(wasOpen&&existsSync(join(root,'request.json')))financialBarrier(db,edition,context);
}
async function start(n,trial=false){
  const cwd=realpathSync(join(root,'current'));
  requireOK(!child&&!closing&&cwd===join(root,'v'+n));
  // A pre-gate slot can start background services before it even speaks IPC.
  requireOK(readFileSync(join(cwd,'server/index.js'),'utf8').startsWith('import {runtimeGate} from "./runtime-gate.js";')&&
    existsSync(join(cwd,'server/runtime-gate.js')));
  sequence=n;edition=db.prepare('SELECT edition FROM shop_edition WHERE id=1').get().edition;
  context=await policy(cwd,edition);
  requireOK(!closing);
  child=spawn(process.execPath,['server/index.js'],{cwd,env:{...process.env,BC_ACTIVATION_PROTOCOL:'693',BC_TRIAL:trial?'1':'0',
    NODE_ENV:'production',HOST:'127.0.0.1',BC_RUNTIME_SEQUENCE:String(n)},stdio:['ignore','inherit','inherit','ipc']});
  child.once('error',()=>waiting?.());
  await answer('READY');
}
async function health(n){
  const p=child;
  requireOK(alive(p)&&n===sequence&&boot&&!closing);
  const get=path=>fetch('http://127.0.0.1:'+Number(PORT)+path,{redirect:'error',signal:AbortSignal.timeout(5000)});
  const data=await (await get('/api/health')).json();
  requireOK(data.boot===boot&&data.runtime===String(n)&&data.phase==='PROTECTED'&&await probeRelease({id:'runtime'},Number(PORT)));
  const page=await get('/admin');
  requireOK(page.ok&&(await page.text()).includes('id="root"'));
  const denied=await get('/api/payments/config');
  return denied.status===503&&alive(p)&&p===child&&!closing;
}
function stable(preparing=false){
  requireOK(!closing&&alive(child)&&control.verifyActive()===sequence&&!existsSync(join(root,'request.json')));
  requireOK(db.pragma('integrity_check',{simple:true})==='ok'&&!db.pragma('foreign_key_check').length);
  financialBarrier(db,edition,{...context,preparing});
}
async function activate(){
  stable(true);
  const id={boot,pid:child.pid,parent:process.pid,sequence,edition,highest:load('state').highest};
  store({...id,stage:'RECONCILING'});
  await answer('SEALED','COMMIT');
  stable();
  store({...id,stage:'AUTHORIZED'});
  authorized=true;
  await answer('OPEN','OPEN');opened=true;
}
async function change(){
  if(!control.info().trial){
    const current=control.verifyActive();
    const slot=join(root,'v'+current);
    const id=db.prepare('SELECT edition FROM shop_edition WHERE id=1').get().edition;
    const verified=await policy(slot,id);
    financialBarrier(db,id,verified);
  }
  try{await control.run({start,stop,health,compatibleSlot})}
  catch(error){
    if(error?.rollbackVerified!==true||closing||!alive(child)||authorized||control.info().trial||control.info().result!=='rollback'||existsSync(join(root,'request.json')))throw error;
  }
  await activate();
}
for(const event of ['SIGINT','SIGTERM'])process.once(event,()=>{closing=true;waiting?.()});
try{
  requireOK(statSync(file).nlink===1);
  technicalBarrier(db);
  const enrolled=existsSync(join(root,'enrolled.json'));
  if(!existsSync(join(root,'activation.json'))){
    requireOK(!enrolled);
    // Initial enrolment is allowed only on a freshly bootstrapped root.
    const fresh=load('state');
    requireOK(!fresh.trial&&!fresh.result&&!fresh.previous&&fresh.active===fresh.highest);
    requireOK(control.verifyActive()===fresh.active&&!existsSync(join(root,'request.json')));
    compatibleSlot(join(root,'v'+fresh.active));
    const identity=statSync(file,{bigint:true});
    atomic(root,'enrolled.json',{protocol:693,first:fresh.active,dev:String(identity.dev),ino:String(identity.ino)});
    store({stage:'QUIET',sequence:fresh.active});
  }
  if(existsSync(join(root,'activation.json'))){
    const prior=load('activation'),binding=load('enrolled'),identity=statSync(file,{bigint:true});
    requireOK(binding.protocol===693&&binding.dev===String(identity.dev)&&binding.ino===String(identity.ino)&&
      Number.isSafeInteger(binding.first)&&binding.first>=1&&binding.first<=control.info().active);
    const s=load('state');
    requireOK(prior.stage==='QUIET'&&(prior.sequence===s.active||
      (s.result==='installed'&&prior.sequence===s.previous&&!s.trial))||
      (prior.stage==='RECONCILING'&&prior.sequence===s.active&&prior.highest===s.highest&&
       !s.trial&&!existsSync(join(root,'request.json'))&&prior.edition===db.prepare('SELECT edition FROM shop_edition WHERE id=1').get()?.edition));
  }
  if(control.info().trial||existsSync(join(root,'request.json')))await change();
  else{const n=control.verifyActive();await start(n);requireOK(await health(n));await activate()}
  while(!closing){
    await wait(500);
    if(closing)break;
    requireOK(alive(child));
    if(existsSync(join(root,'request.json')))await change();
  }
}finally{
  // A failed/lost OPEN or DRAIN acknowledgement must never clear the durable fence.
  if(closing&&opened&&authorized&&alive(child)&&!waiting){
    try{closing=false;await stop()}catch{process.exitCode=1}
  }
  if(alive(child))child.disconnect();
  db.close();lock.close();
}
