import {it,expect,vi} from "vitest";
import fs from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {generateKeyPairSync,sign} from "node:crypto";
import {feed} from "../release-feed.js";
const pairs=[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")];
const keys=pairs.map(p=>p.publicKey.export({format:"pem",type:"spki"}));
const now=Date.now()-10000;
function manifest(changes={}){
 const signed=JSON.stringify({id:"runtime",format:1,api:1,migration:"none",schema:1,edition:"Bancarella",sequence:2,channel:"stable",notes:"Fixture",issued:now,expires:now+60000,os:process.platform,arch:process.arch,node:process.versions.node.split(".")[0],digest:"a".repeat(64),...changes});
 return {signed,signatures:pairs.map(p=>sign(null,Buffer.from(signed),p.privateKey).toString("base64"))};
}
it("offers only after authenticated opt-in; fails closed and persists revocation and replay floor",async()=>{
 const root=fs.mkdtempSync(join(tmpdir(),"bc-offer-test-"));
 const previous=process.env.BC_RELEASE_ORIGIN;
 process.env.BC_RELEASE_ORIGIN="https://updates.example.invalid";
 const state=()=>JSON.parse(fs.readFileSync(join(root,"offer-floor.json")));
 fs.writeFileSync(join(root,"state.json"),JSON.stringify({highest:1}));
 let catalog=[],offline=false;
 const fetch=vi.spyOn(globalThis,"fetch").mockImplementation(async(url,opts)=>{
  expect(url).toBe("https://updates.example.invalid/bancarella-releases/catalog.json");
  expect(opts.redirect).toBe("error");expect(opts.headers).toEqual({});
  if(offline)throw Error("offline");
  return new Response(JSON.stringify(catalog));
 });
 try{
  const c=feed(root,keys,"Bancarella"),other=feed(root,keys,"Bancarella Plus");
  const off=manifest(),on=manifest({offer:"/bancarella-plus",issued:now+1});
  catalog=[off];expect((await c.list()).offer).toBeUndefined();
  catalog=[{...on,signatures:[on.signatures[0]]}];expect((await c.list()).offer).toBeUndefined();
  catalog=[manifest({offer:"https://evil.invalid",issued:now+1})];expect((await c.list()).offer).toBeUndefined();
  const valid=manifest({offer:"/bancarella-plus",issued:now+2});
  catalog=[valid];expect((await c.list()).offer).toEqual({url:"https://updates.example.invalid/bancarella-plus",expires:now+60000});
  expect((await other.list()).offer).toBeUndefined();
  offline=true;await expect(c.list()).rejects.toThrow();offline=false;
  catalog=[valid,manifest({issued:now+3})];expect((await c.list()).offer).toBeUndefined();expect(state().issued).toBe(now+3);
  catalog=[valid];expect((await feed(root,keys,"Bancarella").list()).offer).toBeUndefined();
  catalog=[manifest({issued:now+4,offer:"/bancarella-plus",expires:now+5})];expect((await c.list()).offer).toBeUndefined();
  const next=manifest({sequence:3,offer:"/bancarella-plus"});
  catalog=[next];expect((await c.list()).offer.url).toMatch(/bancarella-plus$/);
  catalog=[next,manifest({sequence:3})];expect((await c.list()).offer).toBeUndefined();expect(state().conflict).toBe(true);
  catalog=[next];expect((await c.list()).offer).toBeUndefined();
  catalog=[manifest({sequence:4,offer:"/bancarella-plus"})];expect((await c.list()).offer).toBeDefined();
  fs.writeFileSync(join(root,"state.json"),JSON.stringify({highest:5}));expect((await c.list()).offer).toBeUndefined();
 }finally{fetch.mockRestore();if(previous===undefined)delete process.env.BC_RELEASE_ORIGIN;else process.env.BC_RELEASE_ORIGIN=previous;fs.rmSync(root,{recursive:true,force:true})}
});

it("delegates display only, rejects replay, invalid signatures, stale or rotated keys",async()=>{
 const root=fs.mkdtempSync(join(tmpdir(),"bc-delegate-"));
 const origin="https://updates.example.invalid";
 vi.stubEnv("BC_RELEASE_ORIGIN",origin);
 fs.writeFileSync(join(root,"state.json"),JSON.stringify({highest:2}));
 const pair=generateKeyPairSync("ed25519");
 const noticeKey=pair.publicKey.export({format:"pem",type:"spki"});
 let catalog=[manifest({noticeKey})],body;
 const send=(revision,visible=true,extra={})=>{
  const signed=JSON.stringify({id:"bc-offer-v1",origin,revision,issued:now,expires:now+60000,visible,...extra});
  body={signed,signature:sign(null,Buffer.from(signed),pair.privateKey).toString("base64")};
 };
 const mock=vi.spyOn(globalThis,"fetch").mockImplementation(async(url,o)=>{
  if(url.endsWith("/catalog.json"))return Response.json(catalog);
  expect(o.credentials).toBe("omit");expect(o.headers).toBeUndefined();
  return Response.json(body);
 });
 try{
  const check=async()=>!!(await feed(root,keys,"Bancarella").list()).offer;
  send(1,false);expect(await check()).toBe(false);
  send(2);expect(await check()).toBe(true);
  send(3,false);expect(await check()).toBe(false);
  send(2);expect(await check()).toBe(false);
  send(4,true,{expires:now+10});expect(await check()).toBe(false);
  send(4,true,{id:"runtime"});expect(await check()).toBe(false);
  send(4);body.signed=body.signed.replace("revision\":4","revision\":5");expect(await check()).toBe(false);
  send(5);expect(await check()).toBe(true);
  const fake=manifest({sequence:4,noticeKey});
  fake.signatures=[sign(null,Buffer.from(fake.signed),pair.privateKey).toString("base64")];
  catalog=[fake];expect(await check()).toBe(false);
  catalog=[manifest({issued:now+1,noticeKey:keys[0]})];expect(await check()).toBe(false);
  catalog=[manifest({issued:now+2})];expect(await check()).toBe(false);
  catalog=[manifest({noticeKey})];expect(await check()).toBe(false);
 }finally{mock.mockRestore();vi.unstubAllEnvs();fs.rmSync(root,{recursive:true,force:true})}
});
