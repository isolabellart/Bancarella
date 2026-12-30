// Observation only. This record is never an input to authorization or financial decisions.
import fs from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
export const observeTransfer=Symbol("runtime transfer measurement");
const stages=["checking","backup","download","verify","staging","queued","failed"];
const issues=[...stages,"storage","space","unresolved"];
const editions=["Bancarella","Bancarella Plus","Bancarella Plus Master"];
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const hex=s=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
export function updateProgress(root){
 if(!root)return;
 const file=join(root,"update-progress.json");
 const read=name=>JSON.parse(fs.readFileSync(join(root,name+".json"),"utf8"));
 let live;
 function write(r){
  const tmp=join(root,randomUUID());
  fs.writeFileSync(tmp,JSON.stringify(r),{flag:"wx",mode:0o600,flush:true});
  fs.renameSync(tmp,file);
  const fd=fs.openSync(root,"r");
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 }
 function status(){
  try{
   if(!fs.existsSync(file))return;
   const {id,phase,at,revision,started,sequence,previous,digest,received,total,backupVerified,target,reason}=read("update-progress");
   if(!stages.includes(phase)||typeof id!=="string"||!/^[a-f0-9-]{36}$/.test(id)||!hex(digest)||
      ![at,revision,started,sequence,previous,received,total].every(valid)||received>total||previous>=sequence)throw Error();
   const data={id,phase,at,revision,sequence,previous,received,total,backupVerified:backupVerified===true,
     target:editions.includes(target)?target:undefined,reason:issues.includes(reason)?reason:undefined};
   if(live===id||phase==="failed")return data;
   const s=read("state");
   // Called behind the authenticated OPEN gate. Never infer success from a queued HTTP request.
   if(!s.trial && s.highest===sequence && backupVerified===true && fs.existsSync(join(root,"requested-"+sequence+".json"))){
    const a=read("activation"),q=read("requested-"+sequence);
    if(q.digest===digest && q.sequence===sequence && q.at>=started && a.stage==="AUTHORIZED" &&
      a.pid===process.pid && a.sequence===s.active && a.highest===s.highest &&
      fs.realpathSync(join(root,"current"))===join(root,"v"+s.active) &&
      ((s.result==="installed"&&s.active===sequence&&s.previous===previous)||
       (s.result==="rollback"&&s.active===previous)))
       return {...data,phase:s.result,active:s.active,revision:revision+1,reason:undefined};
   }
   return {...data,phase:s.trial===sequence||fs.existsSync(join(root,"request.json"))?"queued":"interrupted"};
  }catch{return {phase:"unavailable"}}
 }
 async function run(body,previous,snapshot,action,ready){
  const {sequence,digest}=body;
  if(!valid(sequence)||!valid(previous)||sequence<=previous||sequence<=read("state").highest||!hex(digest)||live)throw Error("Invalid request");
  const r={id:randomUUID(),sequence,digest,previous,started:Date.now(),revision:0,received:0,total:0,backupVerified:false};
  const save=(phase,fields={})=>{
   Object.assign(r,fields,{phase,at:Date.now(),revision:r.revision+1});
   write(r);
  };
  live=r.id;
  let reason;
  try{
   save("checking");
   if(!ready()){reason="unresolved";throw Error("Reconciliation required")}
   const backup=async()=>{
    save("backup");
    const result=await snapshot();
    save(body.operation==="download"?"download":"staging",{backupVerified:true});
    return result;
   };
   const observe=(phase,received,total,target)=>{
    if(!valid(received)||!valid(total)||received>total||!editions.includes(target))throw Error("Invalid measurement");
    if(phase==="download"&&r.total&&received<total&&Date.now()-r.at<200)return;
    save(phase,{received,total,target});
   };
   const result=await action({...body,[observeTransfer]:observe},backup);
   // The queue is already durable. Never invite resubmission if the observer fails here.
   try{save("queued")}catch{}
   return {...result,operationId:r.id};
  }catch(err){
   // The installed supervisor pins runtime-release.js byte for byte. Diagnose
   // its generic refusal here, without changing authorization or retrying.
   if(!reason&&err?.message==="Runtime update refused"){
    try{
     const space=fs.statfsSync(root,{bigint:true});
     if(space.bavail*space.bsize<16777216n)reason="space";
    }catch{/* Retain the observed phase when capacity cannot be measured. */}
   }
   reason ||= err?.code==="ENOSPC"?"space":issues.includes(r.phase)?r.phase:"storage";
   try{save("failed",{reason})}catch{}
   throw err;
  }finally{live=undefined}
 }
 return {run,status};
}
