import {it,expect} from 'vitest';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {updateProgress,observeTransfer} from '../update-progress.js';
const body={operation:"download",sequence:2,digest:"a".repeat(64),pin:"SECRET",access:"TOKEN"};
async function fixture(fn){
 const dir=fs.mkdtempSync(join(tmpdir(),"cc06-"));
 const put=(file,item)=>fs.writeFileSync(join(dir,file+".json"),JSON.stringify(item));
 put("state",{highest:1,active:1});
 try{await fn(updateProgress(dir),put,dir)}finally{fs.rmSync(dir,{recursive:true,force:true})}
}
it('persists measured bytes only and requires the matching verified live worker',()=>fixture(async(p,put,dir)=>{
 await p.run(body,1,async()=>{},async(b,backup)=>{
  await backup();
  b[observeTransfer]('download',17,53,'Bancarella');
  expect(p.status()).toMatchObject({phase:'download',received:17,total:53,backupVerified:true});
  expect(updateProgress(dir).status().phase).toBe('interrupted');
  return {queued:true};
 },()=>true);
 const at=Date.now();
 put('requested-2',{at,digest:body.digest,sequence:2});
 put('state',{highest:2,previous:1,active:2,result:'installed'});
 put('activation',{stage:'RECONCILING',sequence:2,highest:2,pid:process.pid});
 fs.mkdirSync(join(dir,'v2'));fs.symlinkSync('v2',join(dir,'current'));
 expect(p.status().phase).toBe('interrupted');
 put('activation',{stage:'AUTHORIZED',sequence:2,highest:2,pid:process.pid});
 expect(p.status().phase).toBe('installed');
 put('requested-2',{at,digest:"b".repeat(64),sequence:2});
 expect(p.status().phase).toBe('interrupted');
 expect(fs.readFileSync(join(dir,'update-progress.json'),'utf8')).not.toMatch(/SECRET|TOKEN/);
}));
it('blocks unsettled orders before snapshot and conceals provider errors',()=>fixture(async(p)=>{
 const act=async(b,backup)=>backup();
 for(const [ok,reason] of [[false,'unresolved'],[true,'backup']]){
  await expect(p.run(body,1,async()=>{throw Error("PRIVATE")},act,()=>ok)).rejects.toThrow();
  expect(p.status()).toMatchObject({phase:'failed',backupVerified:false,reason});
  expect(JSON.stringify(p.status())).not.toContain("PRIVATE");
 }
}));
it('does not echo invalid local state',()=>fixture(async(p,put)=>{
 put('update-progress',{phase:'PRIVATE'});
 expect(p.status()).toEqual({phase:'unavailable'});
}));
