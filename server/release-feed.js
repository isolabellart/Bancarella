import {observeTransfer} from "./update-progress.js";
import {publicNoticeKey,verifyNotice,readNotice} from "./commercial.js";
// A signed list of regular files. Never invoke a shell, npm or an archive extractor.
import fs from "node:fs";
import {join} from "node:path";
import {randomUUID,createHash,createPublicKey,verify} from "node:crypto";
import {createGunzip} from "node:zlib";
import {pipeline} from "node:stream/promises";
import {Transform} from "node:stream";
import {verifyManifest} from "./signed-release.js";
import {inventory} from "./runtime-release.js";
const MAX=384*1024**2, PACKED=140*1024**2;
const check=b=>{if(!b)throw Error("Release verification failed")};
const read=p=>JSON.parse(fs.readFileSync(p,"utf8"));
const sha=b=>createHash("sha256").update(b).digest("hex");
export function put(dir,name,value){
 const temp=join(dir,randomUUID());
 fs.writeFileSync(temp,JSON.stringify(value),{mode:0o600,flag:"wx",flush:true});
 fs.renameSync(temp,join(dir,name));
 const fd=fs.openSync(dir,"r");try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function quorum(keys,envelope){
 const distinct=new Set();
 check(Array.isArray(keys)&&keys.length>=2&&keys.length<=5&&envelope.signatures.length<=10);
 for(const pem of keys){
  const key=createPublicKey(pem);
  check(key.asymmetricKeyType==="ed25519");
  if(envelope.signatures.some(s=>s.length===88&&verify(null,Buffer.from(envelope.signed),key,Buffer.from(s,"base64"))))
   distinct.add(key.export({type:"spki",format:"der"}).toString("hex"));
 }
 check(distinct.size>=2);
}
// Trust advances only through consecutive metadata signed by both the outgoing and incoming quorums.
export function chain(anchor,history=[]){
 check(Array.isArray(history)&&history.length<=64);
 let keys=anchor,epoch=0;
 for(const proof of history){
  quorum(keys,proof);
  const next=JSON.parse(proof.signed);
  check(next.id==="roots"&&next.epoch===++epoch&&next.issued<=Date.now());
  quorum(next.keys,proof);
  keys=next.keys;
 }
 return keys;
}
export function validate(root,base,envelope,installed=false){
 const anchor=fs.existsSync(join(root,"anchor.json"))?read(join(root,"anchor.json")):base;
 const history=envelope.history||[];
 if(!installed&&fs.existsSync(join(root,"roots.json"))){
  const known=read(join(root,"roots.json"));
  check(JSON.stringify(history.slice(0,known.length))===JSON.stringify(known));
 }
 const keys=chain(anchor,history);
 const raw=JSON.parse(envelope.signed);
 const m=verifyManifest(envelope,keys,installed,raw.edition);
 check(m.id==="runtime"&&typeof m.edition==="string"&&/^[A-Za-z][A-Za-z0-9 ._-]{0,69}$/.test(m.edition));
 check(m.os===process.platform&&m.arch===process.arch&&m.node===process.versions.node.split(".")[0]&&/^[a-f0-9]{64}$/.test(m.digest));
 if(m.archive){
  check(m.abi===process.versions.modules&&m.libc===platformLibc()&&/^[a-f0-9]{64}$/.test(m.archive)&&Number.isSafeInteger(m.bytes)&&m.bytes>0&&m.bytes<=PACKED);
  check(Array.isArray(m.from)&&m.from.length<=2);
 }
 return m;
}
export function platformLibc(){
 if(process.platform!=="linux")return "system";
 return process.report.getReport().header.glibcVersionRuntime?"glibc":"musl";
}
export function safeName(name){
 return typeof name==="string"&&name.length<=700&&/^(server|client)\//.test(name)&&
 name.split("/").every(n=>n&&n!=="."&&n!==".."&&!/[\\:\x00-\x1f]/.test(n)&&!/^\.env(?:$|\.(?!example$))|^\.git$|\.(db|sqlite|bcbak|key|pem)$/i.test(n));
}
function bounded(max,h,observe){
 let size=0;
 return new Transform({transform(chunk,_,cb){
  if((size+=chunk.length)>max)return cb(Error("Size limit"));
  try{h?.update(chunk);observe?.(size)}catch(error){return cb(error)}
  cb(null,chunk);
 }});
}
export async function extract(stream,m,dir,report){
 const tmp=fs.mkdtempSync(join(dir,"stage-")),file=join(tmp,"archive"),raw=join(tmp,"contents"),out=join(tmp,"release");
 try{
  const h=createHash("sha256");
  await pipeline(stream,bounded(m.bytes,h,n=>report?.("download",n,m.bytes,m.edition)),fs.createWriteStream(file,{flags:"wx",mode:0o600}));
  const received=fs.statSync(file).size;
  // A stream can end normally before the signed length. Never report it as complete.
  check(received===m.bytes);
  report?.("verify",received,m.bytes,m.edition);
  check(h.digest("hex")===m.archive);
  await pipeline(fs.createReadStream(file),createGunzip(),bounded(MAX),fs.createWriteStream(raw,{flags:"wx",mode:0o600}));
  const fd=fs.openSync(raw,"r");
  try{
   const bytes=n=>{const b=Buffer.alloc(n);check(fs.readSync(fd,b)===n);return b};
   const length=bytes(4).readUInt32BE();
   check(length<=8*1024**2);
   const entries=JSON.parse(bytes(length));check(Array.isArray(entries)&&entries.length<45000);
   for(const [name,size,mode] of entries){
    check(safeName(name)&&Number.isSafeInteger(size)&&size>=0&&size<=128*1024**2&&[420,493].includes(mode));
    const f=join(out,name);
    fs.mkdirSync(join(f,".."),{recursive:true,mode:0o700});
    fs.writeFileSync(f,bytes(size),{flag:"wx",mode});
    fs.chmodSync(f,mode);
   }
   check(fs.readSync(fd,Buffer.alloc(1))===0);
  }finally{fs.closeSync(fd)}
  check(inventory(out)===m.digest);
  const target=join(dir,"v"+m.sequence);
  if(fs.existsSync(target))check(inventory(target)===m.digest);
  else fs.renameSync(out,target);
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
export function feed(root,keys,edition){
 const configured=process.env.BC_RELEASE_ORIGIN;
 if(!configured)return;
 const origin=new URL(configured);
 check(origin.origin===configured&&(origin.protocol==="https:"||origin.hostname==="127.0.0.1"&&process.env.BC_LOCAL_FEED==="1"));
 const file=join(root,"access.json");
 const saved=()=>fs.existsSync(file)?read(file):{};
 const access=input=>{
  const record=saved();
  const value=input||(record.origin===configured?record.token:"");
  check(!value||typeof value==="string"&&/^[A-Za-z0-9_-]{43,120}$/.test(value));
  return value;
 };
 async function get(path,token,timeout){
  const res=await fetch(configured+"/bancarella-releases/"+path,{headers:token?{Authorization:"Bearer "+token}:{},redirect:"error",signal:AbortSignal.timeout(timeout),cache:"no-store"});
  check(res.status===200);return res.body;
 }
 async function discover(input){
  const token=access(input),chunks=[];let length=0;
  for await(const b of await get("catalog.json",token,15000)){check((length+=b.length)<=512*1024);chunks.push(b)}
  const catalog=JSON.parse(Buffer.concat(chunks));
  check(Array.isArray(catalog)&&catalog.length<=128);
  const found=new Map(),state=read(join(root,"state.json")),free=[];
  for(const envelope of catalog){
   let m;
   try{m=validate(root,keys,envelope)}catch{continue}
   if(edition==="Bancarella"&&m.edition===edition&&m.sequence>=state.highest)
    free.push({m,envelope,fingerprint:sha(envelope.signed)});
   if(!m.archive||!m.from.includes(edition)||m.sequence<=state.highest||m.edition!==edition&&!token)continue;
   if(!found.has(m.edition)||found.get(m.edition).m.sequence<m.sequence)found.set(m.edition,{m,envelope});
  }
  // An omitted offer revokes it; never take an offer from an older valid manifest.
  // Remember the newest verified metadata even when it contains no offer.
  // This state is independent of the installed runtime and is not rolled back with it.
  let offer;
  if(free.length){
   free.sort((a,b)=>b.m.sequence-a.m.sequence||b.m.issued-a.m.issued);
   const {m,fingerprint}=free[0],file=join(root,"offer-floor.json");
   const prior=fs.existsSync(file)?read(file):null;
   const newer=!prior||m.sequence>prior.sequence||m.sequence===prior.sequence&&m.issued>prior.issued;
   const same=prior&&m.sequence===prior.sequence&&m.issued===prior.issued;
   const conflict=free.some(o=>o.m.sequence===m.sequence&&o.m.issued===m.issued&&o.fingerprint!==fingerprint)
    ||same&&(prior.conflict||prior.fingerprint!==fingerprint);
   if(newer||same&&conflict&&!prior.conflict)
    put(root,"offer-floor.json",{sequence:m.sequence,issued:m.issued,fingerprint,conflict});
   if((newer||same)&&!conflict&&m.noticeKey!==undefined&&origin.protocol==="https:"){
    try{
     const anchor=fs.existsSync(join(root,"anchor.json"))?read(join(root,"anchor.json")):keys;
     const key=publicNoticeKey(m.noticeKey,[...anchor,...(free[0].envelope.history||[]).flatMap(h=>JSON.parse(h.signed).keys)]);
     const body=await readNotice(origin.origin+"/bancarella-releases/notice.json");
     const n=verifyNotice(body,key,origin.origin);
     const current=read(file);
     check(!current.conflict&&current.fingerprint===fingerprint&&Date.now()<m.expires);
     const floor="notice-"+sha(m.noticeKey)+".json",path=join(root,floor);
     const last=fs.existsSync(path)?read(path):null,hash=sha(body.signed);
     if(last&&last.revision===n.revision&&last.hash!==hash){
      put(root,floor,{revision:n.revision,hash:null});throw Error("Conflicting notice");
     }
     check(!last||n.revision>last.revision||n.revision===last.revision&&last.hash===hash);
     if(!last||n.revision>last.revision)put(root,floor,{revision:n.revision,hash});
     if(n.visible)offer={url:origin.origin+"/bancarella-plus",expires:Math.min(m.expires,n.expires)};
    }catch{/* Optional notice failure never blocks software updates. */}
   }else if(m.noticeKey===undefined&&(newer||same)&&!conflict&&m.offer==="/bancarella-plus"&&origin.protocol==="https:")
    offer={url:origin.origin+m.offer,expires:m.expires};
  }
  return {items:[...found.values()],offer};
 }
 return {
  async list(input){const {items,offer}=await discover(input);return {offer,items:items.map(({m})=>({edition:m.edition,notes:m.notes,sequence:m.sequence,digest:m.digest,bytes:m.bytes}))}},
  async stage(body){
   const {m,envelope}=(await discover(body.access)).items.find(({m})=>m.sequence===body.sequence&&m.digest===body.digest)||{};
   check(m);
   const space=fs.statfsSync(root);
   if(!(space.bavail*space.bsize>MAX*2+PACKED))
    throw Object.assign(Error("Insufficient staging space"),{code:"ENOSPC"});
   const token=access(body.access);
   const report=body[observeTransfer];
   report?.("download",0,m.bytes,m.edition);
   await extract(await get(m.archive+".bcr",token,180000),m,root,report);
   validate(root,keys,envelope);
   report?.("staging",m.bytes,m.bytes,m.edition);
   put(root,"v"+m.sequence+".json",envelope);
   if(token&&(m.edition!==edition||body.access&&m.from.length>1))put(root,"access.json",{origin:configured,token});
   put(root,"roots.json",envelope.history||[]);
   put(root,"latest.json",{sequence:m.sequence});
  }
 };
}
