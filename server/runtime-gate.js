// This module must be evaluated before db.js opens the shop.
import fs from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {financialBarrier,technicalBarrier} from './runtime-finance.js';

const env=process.env, root=env.BC_RUNTIME_ROOT, n=Number(env.BC_RUNTIME_SEQUENCE);
const dir=dirname(dirname(fileURLToPath(import.meta.url)));
const managed=!!(root||env.BC_RUNTIME_SEQUENCE||env.BC_TRIAL!=null||
  (/^v[1-9]\d*$/.test(dir.split('/').at(-1)) && fs.existsSync(join(dir,'../state.json'))));
function requireOK(ok){if(!ok)throw Error('ACTIVATION_REFUSED')}
const boot=randomUUID(), parent=process.ppid;
let phase=managed?'PROTECTED':'OPEN', db, schema, spill, edition, server;
const streams=new Set();
const guards=[], registrations=[], stops=[], pending=new Set(), checks=[];
let audit;
let uncertain=false,writerLock;
function alive(){return process.connected && process.ppid===parent}
if(managed){
  requireOK(env.BC_ACTIVATION_PROTOCOL==='693'&&root && fs.realpathSync(root)===root && Number.isSafeInteger(n)&&n>0 &&
    dir===join(root,'v'+n)&&fs.realpathSync(join(root,'current'))===dir&&
    process.cwd()===dir && alive() && env.NODE_ENV==='production' &&
    env.HOST==='127.0.0.1' && ['0','1'].includes(env.BC_TRIAL) &&
    env.DB_FILE && fs.realpathSync(env.DB_FILE)===env.DB_FILE && !env.DB_FILE.startsWith(root+'/'));
  process.once('disconnect',()=>{phase='LOST';process.exit(74)});
}
const read=name=>JSON.parse(fs.readFileSync(join(root,name+'.json'),'utf8'));
function preflight(){
  if(!managed)return;
  financialBarrier(db,edition,{root,slot:dir,audit});
  for(const check of checks)requireOK(check()===true);
}
function proof(stage){
  const s=read('state'), a=read('activation');
  requireOK(alive()&&env.BC_TRIAL==='0'&&s.active===n&&s.trial==null&&Number.isSafeInteger(s.highest)&&s.highest>=n&&
    fs.realpathSync(join(root,'current'))===dir&&
    a.stage===stage&&a.boot===boot&&a.pid===process.pid&&a.parent===parent&&
    a.sequence===n&&a.edition===edition&&a.highest===s.highest);
}
function permitted(){
  if(!managed)return true;
  if(phase!=='OPEN')return false;
  try{proof('AUTHORIZED');return !fs.existsSync(join(root,'request.json'))}
  catch{phase='LOST';process.exit(75)}
}
function track(value){
  const p=Promise.resolve(value);
  pending.add(p);p.then(()=>pending.delete(p),()=>{pending.delete(p);uncertain=true});
  return p;
}
function task(fn){
  if(!permitted())return;
  try{return track(fn())}catch(e){uncertain=true;throw e}
}
function service(start){
  if(!managed)return start();
  requireOK(phase==='PROTECTED');registrations.push(start);
}
function every(ms,fn,first=0){
  service(()=>{
    let busy=false;
    const run=()=>{if(!busy&&permitted()){
      busy=true;track((async()=>{try{await fn()}finally{busy=false}})());
    }};
    const t=setInterval(run,ms);t.unref();
    const once=first>0?setTimeout(run,first):null;
    return ()=>{clearInterval(t);clearTimeout(once)};
  });
}
const definitions=()=>db.prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY type,name").all().map(x=>JSON.stringify(x));
function inspect(){
  requireOK(db.inTransaction&&db.pragma('integrity_check',{simple:true})==='ok'&&
    !db.pragma('foreign_key_check').length&&db.pragma('foreign_keys',{simple:true})===1);
  const after=new Set(definitions());
  requireOK(schema.every(x=>after.has(x)));
  requireOK(db.prepare("SELECT edition FROM shop_edition WHERE id=1").get()?.edition===edition);
}
function begin(connection){
  if(!managed){
    requireOK(!env.BC_RUNTIME_ROOT&&!env.BC_RUNTIME_SEQUENCE&&env.BC_TRIAL==null);
    return;
  }
  requireOK(!db&&connection.name===env.DB_FILE&&alive());
  // Independent process-lifetime fence: a surviving old worker blocks a second worker.
  writerLock=new connection.constructor(env.DB_FILE+'.worker-lock',{timeout:0});
  writerLock.exec('BEGIN IMMEDIATE');
  db=connection;
  requireOK(['wal','delete','truncate','persist'].includes(db.pragma('journal_mode',{simple:true})));
  spill=db.pragma('cache_spill',{simple:true});
  db.exec('PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA cache_spill=OFF; BEGIN IMMEDIATE');
  technicalBarrier(db);
  schema=definitions();
  // Forbid even provisional changes to existing commercial data.
  for(const table of ['orders','payment_receipts','products','product_images','zoom_sets','zoom_tiles',
    'xpub_state','digital_purchases','order_delivery','order_status_emails','settings','shop_edition','recovery_state','release_slots',
    ...db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('historical_settlements','plus_sessions','plus_intents','plus_holds','plus_events','plus_delivery','plus_notices','plus_breakdowns','plus_attempts')").all().map(r=>r.name)]){
    for(const op of ['INSERT','UPDATE','DELETE']){
      const name='bc_guard_'+guards.length;
      db.exec('CREATE TEMP TRIGGER '+name+' AFTER '+op+' ON main.'+table+
        " BEGIN SELECT RAISE(ABORT,'BOOT_WRITE'); END");
      guards.push(name);
    }
  }
}
function gate(req,res,next){
  if(permitted()){
    if(managed)track(new Promise(done=>{
      res.once('finish',done);
      res.once('close',()=>{if(!res.writableFinished)uncertain=true;done()});
    }));
    return next();
  }
  res.setHeader('Cache-Control','no-store');
  if(phase==='PROTECTED'&&req.method==='GET'&&req.url==='/api/health')
    return res.json({ok:true,runtime:String(n),boot,phase});
  if(phase==='PROTECTED'&&req.method==='GET'&&req.url==='/admin')
    return res.type('html').send(fs.readFileSync(join(dir,'client/dist/index.html')));
  res.setHeader('Retry-After','30');res.sendStatus(503);
}
function send(kind){process.send({kind,boot,sequence:n,pid:process.pid,edition})}
function ready(listener,id,verifyApplication){
  if(!managed)return;
  server=listener;edition=id;
  requireOK(server.listening&&alive()&&server.address().address==='127.0.0.1'&&
    server.address().port===Number(env.PORT)&&phase==='PROTECTED');
  inspect();
  if(verifyApplication)requireOK(verifyApplication());
  process.on('message',m=>{
    try{
      requireOK(alive()&&m?.boot===boot&&m.sequence===n&&m.pid===process.pid);
      if(m.kind==='DRAIN'&&phase==='OPEN'){
        phase='DRAINING';
        void drain().catch(()=>process.exit(76));return;
      }
      if(m.kind==='COMMIT'&&phase==='PROTECTED'){
        proof('RECONCILING');inspect();
        preflight();
        for(const name of guards)db.exec('DROP TRIGGER temp.'+name);
        proof('RECONCILING');db.exec('COMMIT');
        db.pragma('cache_spill='+Number(spill));
        phase='SEALED';send('SEALED');return;
      }
      if(m.kind==='OPEN'&&phase==='SEALED'){
        proof('AUTHORIZED');
        db.transaction(()=>{
          preflight();
          requireOK(!fs.existsSync(join(root,'request.json')));
          proof('AUTHORIZED');
        }).immediate();
        proof('AUTHORIZED');phase='OPEN';
        for(const start of registrations){
          requireOK(permitted());const stop=start();
          requireOK(typeof stop==='function');stops.push(stop);
        }
        send('OPEN');return;
      }
      throw Error();
    }catch{process.exit(77)}
  });
  send('READY');
}
async function drain(){
  const closed=new Promise((ok,fail)=>server.close(err=>err?fail(err):ok()));
  for(const close of streams)close();
  await Promise.all(stops.reverse().map(async stop=>stop()));
  await closed;
  while(pending.size)await Promise.all([...pending]);
  requireOK(!uncertain&&!db.inTransaction&&alive());
  db.close();writerLock.close();phase='CLOSED';send('DRAINED');
}
export const runtimeGate={managed,preflight,
  stream(close,res){if(managed){streams.add(close);res.once('close',()=>streams.delete(close))}},gate,begin,ready,service,every,task,track,permitted,
  history(fn){if(managed){requireOK(!audit&&phase==='PROTECTED'&&typeof fn==='function');audit=fn}},
  check(fn){if(managed){requireOK(phase==='PROTECTED');checks.push(fn)}}};
