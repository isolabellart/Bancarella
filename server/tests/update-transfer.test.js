import {it,expect,vi} from 'vitest';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {generateKeyPairSync,sign} from 'node:crypto';
import {feed,platformLibc} from '../release-feed.js';
import {updateProgress} from '../update-progress.js';

const pairs=[1,2].map(()=>generateKeyPairSync('ed25519'));
const keys=pairs.map(p=>p.publicKey.export({format:'pem',type:'spki'}));

for(const [scenario,reason] of [['space','space'],['short','download'],['corrupt','verify'],['interrupted','download']]){
 it('rejects '+scenario+' without activating or overstating transferred bytes',async()=>{
  const dir=fs.mkdtempSync(join(tmpdir(),'bc-transfer-'));
  const state=JSON.stringify({active:1,highest:1});
  fs.writeFileSync(join(dir,'state.json'),state);
  const issued=Date.now()-1000, total=64;
  const meta={id:'runtime',format:1,api:1,migration:'none',schema:1,edition:'Bancarella',
   sequence:2,channel:'stable',notes:'Fixture',issued,expires:issued+60000,os:process.platform,
   arch:process.arch,node:process.versions.node.split('.')[0],abi:process.versions.modules,
   libc:platformLibc(),digest:'a'.repeat(64),archive:'b'.repeat(64),bytes:total,from:['Bancarella']};
  const signed=JSON.stringify(meta);
  const envelope={signed,signatures:pairs.map(p=>sign(null,Buffer.from(signed),p.privateKey).toString('base64'))};
  vi.stubEnv('BC_RELEASE_ORIGIN','https://test.invalid');
  let gets=0;
  vi.spyOn(fs,'statfsSync').mockReturnValue({bavail:scenario==='space'?1:1000000,bsize:4096});
  vi.spyOn(globalThis,'fetch').mockImplementation(async url=>{
   if(url.endsWith('/catalog.json'))return new Response(JSON.stringify([envelope]));
   gets++;
   if(scenario==='interrupted')throw Error('private provider detail');
   return new Response(new Uint8Array(scenario==='short'?17:total));
  });
  try{
   const channel=feed(dir,keys,'Bancarella'),observer=updateProgress(dir);
   const body={sequence:2,operation:'download',digest:meta.digest};
   await expect(observer.run(body,1,async()=>{},async(input,backup)=>{
    await backup();await channel.stage(input);
   },()=>true)).rejects.toThrow();
   const record=observer.status();
   expect(gets).toBe(scenario==='space'?0:1);
   expect(record.phase).toBe('failed');
   expect(record.reason).toBe(reason);
   if(scenario==='short')expect(record.received).toBeLessThan(total);
   expect(JSON.stringify(record)).not.toContain('private provider detail');
   expect(fs.readFileSync(join(dir,'state.json'),'utf8')).toBe(state);
   expect(fs.readdirSync(dir).filter(f=>/^(stage-|v2|latest|request)/.test(f))).toEqual([]);
  }finally{
   vi.restoreAllMocks();vi.unstubAllEnvs();fs.rmSync(dir,{recursive:true,force:true});
  }
 });
}

it('retains the fixed supervisor protocol used by the installed runtime',async()=>{
 const {createHash}=await import('node:crypto');
 const expected={
  'runtime-supervisor.mjs':'14dba42471e199f9a6c0fb9ed811418fd4b9066ed4be04f00bfb1a16623dfcb1',
  'runtime-gate.js':'ab4dcd7294697590d7dc615df6ed52d0452f5f704ed8dddd5f526e77da0b559d',
  'runtime-finance.js':'062c6441cd3f4d18d4defd9dc8bb491c83947266d0f2bc15c72bcd5a1da83454',
  'runtime-release.js':'52a165fdfc81b0d379e93a9a24c29a338b41db8d5e753dacae25f8c43eff5b64',
 };
 for(const [path,hash] of Object.entries(expected))
  expect(createHash('sha256').update(fs.readFileSync(new URL('../'+path,import.meta.url))).digest('hex')).toBe(hash);
});

it('reports the fixed runtime space floor only on a confirmed low-space refusal',async()=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'bc-runtime-space-'));
 try{
  fs.writeFileSync(join(dir,'state.json'),JSON.stringify({active:1,highest:1}));
  const body={sequence:2,operation:'download',digest:'b'.repeat(64)};
  const observer=updateProgress(dir);
  const stat=vi.spyOn(fs,'statfsSync');
  for(const [blocks,reason] of [[4095n,'space'],[4096n,'checking'],[null,'checking']]){
   if(blocks===null)stat.mockImplementation(()=>{throw Error('private detail')});
   else stat.mockReturnValue({bavail:blocks,bsize:4096n});
   await expect(observer.run(body,1,async()=>{},async()=>{throw Error('Runtime update refused')},()=>true)).rejects.toThrow('Runtime update refused');
   expect(observer.status()).toMatchObject({reason,phase:'failed'});
  }
 }finally{vi.restoreAllMocks();fs.rmSync(dir,{recursive:true,force:true})}
});
