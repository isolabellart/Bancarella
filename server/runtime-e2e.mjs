// Real worker + single supervisor, isolated synthetic shop and temporary signing roots.
import fs from "node:fs";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {spawn,execFileSync} from "node:child_process";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";
import {randomBytes,generateKeyPairSync,sign,randomInt} from "node:crypto";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import {inventory} from "./runtime-release.js";
import {edition} from "./edition.js";
const tmp=fs.realpathSync(fs.mkdtempSync(join(tmpdir(),"bc-real-")));
const root=join(tmp,"runtime"),source=resolve(import.meta.dirname,"..");
fs.mkdirSync(root,{mode:0o700});
const pairs=[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")];
const keys=pairs.map(p=>p.publicKey.export({format:"pem",type:"spki"}));
const write=(name,data)=>fs.writeFileSync(join(root,name),JSON.stringify(data),{flag:"wx"});
for(const sequence of [1,2,3]){
 const dir=join(root,"v"+sequence);
 const copy=name=>fs.cpSync(join(source,name),join(dir,name),{recursive:true,verbatimSymlinks:true});
 for(const name of ["client/src","client/package.json","client/dist","client/package-lock.json","server/node_modules","server/package.json","server/package-lock.json"])copy(name);
 for(const item of fs.readdirSync(import.meta.dirname))if(/\.(?:m?js|json)$/.test(item)&&!item.startsWith("package")&&item!=="update-keys.json")copy("server/"+item);
 for(const folder of ["onchain","plus","master"])if(fs.existsSync(join(source,"server",folder)))copy("server/"+folder);
 write("v"+sequence+"/server/update-keys.json",keys);
 if(sequence===3)fs.writeFileSync(join(dir,"client/dist/index.html"),"<body>synthetic health failure</body>");
 fs.appendFileSync(join(dir,"server/index.js"),"\n// synthetic revision "+sequence+"\n");
 fs.appendFileSync(join(dir,"client/dist/index.html"),"<!-- revision "+sequence+" -->");
 const signed=JSON.stringify({id:"runtime",format:1,api:1,migration:"none",schema:1,edition,sequence,channel:"stable",notes:"test",issued:Date.now(),expires:Date.now()+300000,os:process.platform,arch:process.arch,node:process.versions.node.split('.')[0],digest:inventory(dir)});
 write("v"+sequence+".json",{signed,signatures:pairs.map(p=>sign(null,Buffer.from(signed),p.privateKey).toString("base64"))});
}
write("state.json",{active:1,highest:1});write("latest.json",{sequence:2});fs.symlinkSync("v1",join(root,"current"));
const random=()=>randomBytes(32).toString("hex");
const env={HOST:"127.0.0.1",PORT:String(randomInt(26000,39000)),ADMIN_PIN:random(),SESSION_SECRET:random(),DB_FILE:join(tmp,"shop.db"),ONCHAIN_ENABLED:"false",SMTP_ENABLED:"false",ENABLE_WEBHOOKS:"false"};
const config=join(tmp,".env");
fs.writeFileSync(config,Object.entries(env).map(x=>x.join("=")).join("\n"),{mode:0o600});
// Refuse an unprepared store, then provision only the disposable test database.
// The production supervisor must never create or migrate these tables.
const {technicalBarrier}=await import("./runtime-finance.js");
const blank=new Database(env.DB_FILE);
assert.throws(()=>technicalBarrier(blank),/SCHEMA_REQUIRED_recovery_state/);
blank.close();
execFileSync(process.execPath,["--input-type=module","-e",`
  import {db} from "./db.js";
  import {securityTables} from "./admin-security.js";
  import {initializeSlots,technicalBarrier} from "./runtime-finance.js";
  securityTables(db);initializeSlots(db);technicalBarrier(db);
  db.close();
`],{cwd:import.meta.dirname,env:{...env,HOME:tmp,PATH:process.env.PATH,NODE_ENV:"test",DOTENV_CONFIG_PATH:config}});

const guard=join(tmp,"local.cjs");
fs.writeFileSync(guard,`const net=require('node:net'); const original=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){const p=Array.isArray(args[0])?args[0][0]:args[0];
if(!String(p?.path||p).startsWith(__dirname+"/pm2/")&&(p?.host||args[1])!=="127.0.0.1")throw Error("Off-machine request refused");return original.apply(this,args)};`);
const pm2=process.argv.includes("--pm2");
const entry=join(root,"v1/server/runtime-supervisor.mjs");
// The supervisor drains its own worker. PM2 must signal only its direct child.
const ecosystem=join(tmp,"ecosystem.config.cjs");
if(pm2) fs.writeFileSync(ecosystem,"module.exports="+JSON.stringify({apps:[{
 name:"bc-lab",script:entry,cwd:tmp,instances:1,exec_mode:"fork",
 autorestart:false,treekill:false,kill_timeout:30000
}]}),{flag:"wx",mode:0o600});
const child=spawn(pm2?"pm2-runtime":process.execPath,pm2?["start",ecosystem]:[entry],{env:{...env,PM2_HOME:join(tmp,"pm2"),PM2_DISCRETE_MODE:"true",PATH:process.env.PATH,HOME:tmp,NODE_OPTIONS:"--require="+guard,DOTENV_CONFIG_PATH:config,BC_RUNTIME_ROOT:root},cwd:tmp,stdio:"inherit"});
const done=once(child,"exit");
let completed=false;
let cookie="",csrf="";
const url="http://127.0.0.1:"+env.PORT;
async function waitFor(n,expected){
 for(let i=0;i<100;i++){
  assert.equal(child.exitCode,null);
  try{
   const status=JSON.parse(fs.readFileSync(join(root,"state.json")));
   if(!status.trial&&(!expected||status.result===expected)&&status.active===n&&(await (await fetch(url+"/api/health")).json()).runtime===String(n)&& (await fetch(url+"/api/admin/me")).ok &&
    (await (await fetch(url+"/admin")).text()).includes("revision "+n))return;
  }catch{}
  await delay(250);
 }
 throw Error("No healthy application");
}
async function call(path,body){
 const r=await fetch(url+"/api/admin/"+path,{method:body?"POST":"GET",headers:{cookie,"Content-Type":"application/json","X-BC-CSRF":csrf},body:body&&JSON.stringify(body)});
 assert.equal(r.status,200,path+" "+r.status);
 if(!cookie)cookie=r.headers.getSetCookie().map(s=>s.split(";")[0]).join("; ");
 return r.json();
}
try{
 await waitFor(1);
 const pin=env.ADMIN_PIN;
 await call("login",{pin});
 csrf=(await call("security")).csrf;
 const {runtime}=await call("updates");
 assert.equal(runtime.next.sequence,2);
 assert((await call("updates/apply",{operation:"runtime",pin,password:random(),...runtime.next})).queued);
 await waitFor(2);
 assert.equal(fs.readdirSync(join(tmp,".bancarella-recovery")).filter(x=>x.endsWith(".bcbak")).length,1);
 console.log("Admin HTTP → verified encrypted backup → supervisor → revision 2 backend + frontend OK");
 fs.writeFileSync(join(root,"latest.json"),JSON.stringify({sequence:3}));
 cookie="";csrf="";
 await call("login",{pin});
 csrf=(await call("security")).csrf;
 const update=(await call("updates")).runtime;
 assert.equal(update.next.sequence,3);
 assert((await call("updates/apply",{operation:"runtime",pin,password:random(),...update.next})).queued);
 await waitFor(2,"rollback");
 assert.equal(fs.readdirSync(join(tmp,".bancarella-recovery")).filter(x=>x.endsWith(".bcbak")).length,2);
 console.log("Deliberately incomplete frontend refused. Signed revision 2 restored.");
 completed=true;
}finally{
 child.kill("SIGTERM");await done;
 try{
  if(completed){
   const marker=JSON.parse(fs.readFileSync(join(root,"activation.json")));
   assert.equal(marker.stage,"QUIET");
   assert.equal(marker.sequence,2);
   console.log("Verified QUIET on revision 2 after shutdown.");
  }
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
