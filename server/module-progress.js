// Observes signed local packages without changing the database schema or trust policy.
import fs from "node:fs";
import {dirname} from "node:path";
import {randomUUID} from "node:crypto";
const phases=["checking","backup","verify","staging","health","installed","rollback","disabled","failed"];
const issues=["backup","verify","staging","health","unresolved","space","storage"];
const valid=x=>Number.isSafeInteger(x)&&x>=0;
export function moduleProgress(db,read,load){
 let live;
 const path=slot=>db.name+"."+slot+".progress.json";
 function status(slot){
  try{
   if(!fs.existsSync(path(slot)))return;
   const {id,at,revision,sequence,previous,phase,backupVerified,reason,operation}=JSON.parse(fs.readFileSync(path(slot),"utf8"));
   if(![at,revision,sequence,previous].every(valid)||at>8640000000000000||
      !phases.includes(phase)||typeof id!=="string"||!/^[0-9a-f-]{36}$/.test(id)||
      !["install","rollback","disable"].includes(operation))throw Error();
   const data={id,at,revision,sequence,phase,slot,backupVerified:backupVerified===true,reason:issues.includes(reason)?reason:undefined};
   if(phase==="failed"||id===live)return data;
   const row=read(slot);
   if(!row?.trial&&backupVerified===true){
    const active=load(slot)?.sequence||0;
    if(operation==="install"&&row?.highest===sequence){
     if(active===sequence)return {...data,phase:"installed",active};
     if(active===previous)return {...data,phase:"rollback",active};
    }
    if(phase==="disabled"&&!active&&operation==="disable")return {...data,active};
    if(phase==="rollback"&&operation==="rollback"&&active===sequence)return {...data,active};
   }
   return {...data,phase:"interrupted"};
  }catch{return {slot,phase:"unavailable"}}
 }
 function start(slot,operation,sequence,previous){
  const state={id:randomUUID(),revision:0,operation,sequence,previous,backupVerified:false};
  const file=path(slot);
  function set(phase,reason){
   Object.assign(state,{phase,reason,at:Date.now(),revision:state.revision+1});
   const tmp=file+"."+randomUUID();
   fs.writeFileSync(tmp,JSON.stringify(state),{flag:"wx",mode:0o600,flush:true});
   fs.renameSync(tmp,file);
   const fd=fs.openSync(dirname(file),"r");
   try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  }
  live=state.id;
  return {
   id:state.id,set,
   backed(){state.backupVerified=true;set("verify")},
   finish(phase,error){
    try{
     const reason=error?.code==="ENOSPC"?"space":issues.includes(state.phase)?state.phase:"unresolved";
     set(phase,error?reason:undefined);
    }catch{/* Reconcile with the actual slot on reload. */}
    finally{live=undefined}
   }
  };
 }
 return {start,status};
}
