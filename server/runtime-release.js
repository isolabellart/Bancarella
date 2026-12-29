// Fixed local inbox. Only the offline controller can switch a complete installation.
import fs from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {edition} from './edition.js';
import {feed,validate} from './release-feed.js';
function check(ok){if(!ok) throw Error('Runtime update refused')}
const hash=data=>createHash("sha256").update(data).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
export function inventory(root){
  check(fs.realpathSync(root)===root);
  for(const name of ['client/dist/index.html','server/index.js','server/package-lock.json','client/package-lock.json'])
    check(fs.statSync(join(root,name)).isFile());
  const h=createHash('sha256');
  function visit(base){
    for(const n of fs.readdirSync(base).sort()){
      const f=join(base,n),s=fs.lstatSync(f),name=relative(root,f);
      check(!/^\.env(?:$|\.(?!example$))|\.(?:db|sqlite|pem|bcbak|key)$/.test(n));
      if(s.isDirectory())visit(f);
      else if(s.isSymbolicLink()){
        const link=fs.readlinkSync(f);
        check(!link.startsWith('/')&&fs.realpathSync(f).startsWith(root+'/'));
        h.update(JSON.stringify([name,'link',link]));
      } else {
        check(s.isFile()&&s.nlink===1);
        h.update(JSON.stringify([name,s.mode&511,hash(fs.readFileSync(f))]));
      }
    }
  }
  visit(root);return h.digest('hex');
}
function syncDir(root){
  const fd=fs.openSync(root,"r");try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
export function atomic(root,name,value){
  const tmp=join(root,randomUUID());
  fs.writeFileSync(tmp,JSON.stringify(value),{flag:'wx',mode:0o600,flush:true});
  fs.renameSync(tmp,join(root,name));
  syncDir(root);
}
export function runtime(root,db,keys){
  check(fs.realpathSync(root)===root && !(fs.statSync(root).mode&63) && fs.statSync(root).uid===process.getuid());
  const stateFile=join(root,'state.json'),link=join(root,'current'),queue=join(root,'request.json');
  const slot=n=>{check(Number.isSafeInteger(n)&&n>0);return join(root,'v'+n)};
  function state(){
    const s=read(stateFile);
    check(Number.isSafeInteger(s.active)&&s.active>0&&Number.isSafeInteger(s.highest)&&s.highest>=s.active);
    check(s.trial==null||(s.trial===s.highest&&s.trial>s.active&&Array.isArray(s.original)&&s.original.length>0));
    return s;
  }
  const activeEdition=()=>db.prepare("SELECT edition FROM shop_edition WHERE id=1").pluck().get()||edition;
  const channel=feed(root,keys,edition);
  function verify(n,installed=false,deep=false){
    const m=validate(root,keys,read(join(root,'v'+n+'.json')),installed);
    if(!installed)check(m.edition===activeEdition()||m.archive&&m.from.includes(activeEdition()));
    check(m.id==='runtime'&&m.sequence===n&&m.node===process.versions.node.split('.')[0]&&m.os===process.platform&&m.arch===process.arch&&/^[a-f0-9]{64}$/.test(m.digest));
    if(deep)check(inventory(slot(n))===m.digest);
    return m;
  }
  function candidate(){
    const s=state(),n=read(join(root,'latest.json')).sequence;
    check(!s.trial && s.highest>=s.active && n>s.highest && fs.realpathSync(link)===slot(s.active));
    return verify(n);
  }
  function ready(){
    const space=fs.statfsSync(root,{bigint:true});
    if(space.bavail*space.bsize<16777216n)throw Object.assign(Error("Insufficient runtime space"),{code:"ENOSPC"});
    check(!db.prepare("SELECT hold FROM recovery_state WHERE id=1").pluck().get() &&
      db.prepare("SELECT edition FROM shop_edition WHERE id=1").pluck().get()===verify(state().active,true).edition &&
      !db.prepare("SELECT 1 FROM orders WHERE status IN ('PENDING','PAYMENT_REVIEW')").get() &&
      !db.prepare("SELECT 1 FROM release_slots WHERE id='web' AND active IS NOT NULL").get());
  }
  function info(){
    const s=state();
    let next;
    try{const m=candidate(); next={sequence:m.sequence,notes:m.notes,digest:m.digest}}catch{}
    return {online:!!channel,active:s.active,next,trial:s.trial,pending:fs.existsSync(queue),result:s.result};
  }
  async function download(body,backup){
    check(channel && !state().trial && !fs.existsSync(queue));
    const {items}=await channel.list(body.access);
    check(items.some(m=>m.sequence===body.sequence && m.digest===body.digest));
    ready();
    const snapshot=await backup();
    ready();
    check(!state().trial && !fs.existsSync(queue));
    // Stage rechecks authorization and signed metadata after the snapshot.
    await channel.stage(body);
    return request(body,async()=>snapshot);
  }
  async function request(body,backup){
    const m=candidate();
    check(m.sequence===body.sequence && m.digest===body.digest&&!fs.existsSync(queue));
    ready();await backup();ready();check(candidate().digest===m.digest);
    const tmp=join(root,randomUUID());
    fs.writeFileSync(tmp,JSON.stringify({sequence:m.sequence,digest:m.digest,at:Date.now()}),{flag:'wx',mode:0o600,flush:true});
    try{fs.linkSync(tmp,queue);syncDir(root)}finally{fs.unlinkSync(tmp)}
    return {ok:true,queued:true};
  }
  function select(n){
    const tmp=join(root,randomUUID());
    fs.symlinkSync('v'+n,tmp);fs.renameSync(tmp,link);syncDir(root);
  }
  // One supervisor only. stop() must wait for all writers. Never move or restore the shared DB.
  async function run({stop,start,health,compatibleSlot}){
    const s=state();
    check(s.highest>=s.active);
    const integrity=()=>check(db.pragma("integrity_check",{simple:true})==="ok"&&!db.pragma("foreign_key_check").length);
    const definitions=()=>db.prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY type,name").all().map(row=>hash(JSON.stringify(row)));
    const schema=()=>hash(JSON.stringify(definitions()));
    function compatible(){
      if(schema()===s.schema)return true;
      const after=new Set(definitions());
      return !!s.original&&s.original.every(h=>after.has(h));
    }
    function transition(target){
      if(activeEdition()===target)return;
      db.transaction(()=>{
        check(!db.prepare("SELECT 1 FROM orders WHERE status IN ('PENDING','PAYMENT_REVIEW')").get());
        check(db.prepare("UPDATE shop_edition SET edition=? WHERE id=1").run(target).changes===1);
        db.exec("DELETE FROM admin_sessions;UPDATE release_slots SET active=NULL,previous=NULL,trial=0");
      }).immediate();
    }
    async function revert(){
      await stop();integrity();check(compatible());
      const previous=verify(s.active,true,true);
      if(compatibleSlot)compatibleSlot(slot(s.active));
      transition(previous.edition);
      select(s.active);await start(s.active);check(await health(s.active));
      integrity();check(compatible()&&activeEdition()===verify(s.active,true,true).edition);
      atomic(root,'state.json',{...s,trial:null,result:'rollback'});
    }
    if(s.trial){
      if(fs.existsSync(queue))fs.renameSync(queue,join(root,'interrupted-'+randomUUID()+'.json'));
      return revert();
    }
    const req=read(queue),next=candidate();
    check(req.sequence===next.sequence&&req.digest===next.digest&&Math.abs(req.at-Date.now())<900000);
    verify(next.sequence,false,true);verify(s.active,true,true);ready();
    if(compatibleSlot){compatibleSlot(slot(s.active));compatibleSlot(slot(next.sequence))}
    // Freeze admission and require positive drain + exit BEFORE touching trial.
    await stop();ready();integrity();
    check(candidate().digest===next.digest);
    s.trial=next.sequence;s.highest=next.sequence;s.schema=schema();s.original=definitions();
    atomic(root,'state.json',s);
    try{
      fs.renameSync(queue,join(root,'requested-'+next.sequence+'.json'));
      ready();integrity();
      check(schema()===s.schema&&verify(next.sequence,false,true).digest===next.digest);
      transition(next.edition);select(next.sequence);await start(next.sequence,true);
      check(await health(next.sequence));integrity();check(compatible()&&activeEdition()===next.edition);

      // Keep the durable trial open until the normal worker is healthy.
      await stop();
      integrity();check(compatible()&&activeEdition()===next.edition);
      await start(next.sequence,false);
      check(await health(next.sequence));
      integrity();check(compatible()&&activeEdition()===next.edition);

      atomic(root,'state.json',{active:next.sequence,highest:next.sequence,previous:s.active,result:'installed'});
    }catch(error){
      // A rename followed by a failed directory sync is an ambiguous commit.
      // Never revert a possibly committed selection.
      const disk=state();check(disk.active===s.active&&disk.trial===next.sequence);
      await revert();throw Object.assign(Error("Rollback verified"),{rollbackVerified:true,cause:error})
    }
  }
  function verifyActive(){
    const s=state();check(!s.trial && s.highest>=s.active && fs.realpathSync(link)===slot(s.active));
    check(verify(s.active,true,true).edition===activeEdition());
    return s.active;
  }
  return {info,request,download,run,verifyActive,channel};
}
