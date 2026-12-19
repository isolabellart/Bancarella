// Fixed command for a single PM2 fork process. All persistent paths are external.
import {spawn} from "node:child_process";
import {once} from "node:events";
import {setTimeout as wait} from "node:timers/promises";
import {realpathSync,existsSync,renameSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import Database from "better-sqlite3";
import {runtime} from "./runtime-release.js";
import {trustRoots} from "./signed-release.js";
import {probeRelease} from "./release-health.js";
const {BC_RUNTIME_ROOT:root,DB_FILE:file,DOTENV_CONFIG_PATH:config,PORT}=process.env;
if(!process.getuid()||![root,file,config].every(p=>p&&isAbsolute(p)&&realpathSync(p)===p)||
   [file,config].some(p=>p.startsWith(root+"/"))||trustRoots().length<2||!Number.isInteger(Number(PORT))||Number(PORT)<1024||Number(PORT)>65535) throw Error("Missing isolated runtime configuration");
const db=new Database(file,{fileMustExist:true});
const control=runtime(root,db,trustRoots());
let child,closing=false;
async function stop(){
  const p=child;if(!p)return;
  if(p.exitCode===null&&!p.signalCode){
    const done=once(p,"exit");p.kill("SIGTERM");
    await Promise.race([done,wait(15000,null,{ref:false}).then(()=>{throw Error("Writer still running")})]);
  }
  child=null;
}
function start(sequence,trial=false){
  const cwd=realpathSync(join(root,"current"));
  if(child||closing||cwd!==join(root,"v"+sequence))throw Error("Unexpected active directory");
  child=spawn(process.execPath,["server/index.js"],{cwd,env:{...process.env,BC_TRIAL:trial?"1":"0",NODE_ENV:"production",HOST:"127.0.0.1",BC_RUNTIME_SEQUENCE:String(sequence)},stdio:["ignore","inherit","inherit","ipc"]});
}
async function health(sequence){
  for(let i=0;i<30;i++){
    if(!child||child.exitCode!==null||child.signalCode)return false;
    try{
      const data=await (await fetch("http://127.0.0.1:"+Number(PORT)+"/api/health",{redirect:"error",signal:AbortSignal.timeout(1000)})).json();
      if(data.runtime===String(sequence)&&await probeRelease({id:"runtime"},Number(PORT))){
        const page=await fetch("http://127.0.0.1:"+Number(PORT)+"/admin",{redirect:"error",signal:AbortSignal.timeout(2000)});
        if(page.ok&&(await page.text()).includes('id="root"'))return true;
      }
    }catch{}
    await wait(400);
  }
  return false;
}
for(const event of ["SIGINT","SIGTERM"])process.once(event,()=>{closing=true;void stop()});
try{
  if(control.info().trial)await control.run({stop,start,health});
  else {const n=control.verifyActive();start(n);if(!await health(n)&&!closing)throw Error("Startup failed")}
  while(!closing){
    await wait(2000);
    if(closing)break;
    if(!child||child.exitCode!==null||child.signalCode)throw Error("Worker stopped");
    if(existsSync(join(root,"request.json"))) {
      try{
        await control.run({stop,start,health});
        if(control.info().result==="installed"){
          await stop();const n=control.verifyActive();start(n);
          if(!await health(n))throw Error("Final startup failed");
        }
      }
      catch{if(closing)break;
        if(!child||control.info().trial)throw Error("Reconciliation required");
        console.error("Runtime request rejected or rolled back");
        if(existsSync(join(root,"request.json")))renameSync(join(root,"request.json"),join(root,"rejected-"+Date.now()+".json"));
      }
    }
  }
}finally{await stop();db.close()}
