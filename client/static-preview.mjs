// Rebuild the static /Bancarella/ storefront from a new, temporary Studio only.
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {once} from "node:events";
import fs from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {build} from "vite";
import assert from "node:assert/strict";
import {edition} from "../server/edition.js";
assert.equal(edition,"Bancarella");
process.umask(0o077);
const prefix=process.argv[3]==="root"?"/":"/Bancarella/";
const origin="http://127.0.0.1:8080",root=import.meta.dirname,output=resolve(process.argv[2],"Bancarella");
fs.mkdirSync(output,{recursive:false});
const home=fs.mkdtempSync(join(tmpdir(),"bc-static-"));
const child=spawn(process.execPath,[join(root,"../server/studio.mjs")],{env:{HOME:home,PATH:process.env.PATH},stdio:["ignore","pipe","inherit"]});
const done=once(child,"exit");
let ready=false;
const data={};
try{
 for await(const line of createInterface({input:child.stdout}))if(line.includes("PIN:")){ready=true;break}
 assert(ready&&child.exitCode===null);
 async function get(path){
  assert(path.startsWith("/api/")&&child.exitCode===null);
  const r=await fetch(origin+path,{redirect:"error",signal:AbortSignal.timeout(10000)});
  assert.equal(r.status,200);
  return r;
 }
 const settings=await (await get("/api/public-settings")).json();
 assert(settings.studioLocal);
 Object.assign(settings,{storeName:"Bancarella",studioLocal:false,embedCode:"",heroEyebrow:"Bancarella · Sample catalogue",heroEyebrowIt:"Bancarella · Catalogo di prova",logo:"data:image/webp;base64,"+fs.readFileSync(join(root,"public/bancarella/bancarella.webp")).toString("base64")});
 Object.assign(settings,{nostrRelays:[],brandCaption:"Bitcoin · Demo",brandCaptionIt:"Bitcoin · Demo",heroTitleLine:"Your shop.",heroTitleAccent:"Your freedom.",heroTitleLineIt:"Il tuo negozio.",heroTitleAccentIt:"La tua libertà.",manifestoSignature:"Bancarella",manifestoSignatureIt:"Bancarella",heroPhotoSignature:"Bancarella",heroPhotoSignatureIt:"Bancarella",heroPhotoCaption:"Sample catalogue",heroPhotoCaptionIt:"Catalogo di prova",aboutIntro:"Fictional store for exploring Bancarella.",aboutIntroIt:"Un negozio immaginario per esplorare Bancarella.",heroLine:"Your shop. Your Bitcoin. Your freedom."});
 // Use only fields understood by the storefront; never carry private artwork or embed content.
 for (const field of ["logoDark","logoLight"]) settings[field]=settings.logo;
 Object.assign(settings,{heroPhoto:"",nostrCommentsEnabled:false,homepageThoughtsEnabled:false,heroEyebrow:"",heroEyebrowIt:""});
 data["/public-settings"]=settings;
 data["/nostr/me"]={loggedIn:false};
 data["/public/nostr-testimonials"]={testimonials:[]};
 data["/public/preview-comments-settings"]={enabled:false};
 const products=await (await get("/api/products")).json();
 assert(products.length>0&&products.every(p=>/^Demo 0[1-7]$/.test(p.title)&&!p.hidden));
 data["/products"]=products;
 for(const p of products){
  const key="/products/"+p.id;
  const detail=await (await get("/api"+key+"?images=urls")).json();
  const bytes=async url=>{
   const response=await get(url);
   const mime=response.headers.get("content-type").split(";")[0];
   assert(/^image\/(webp|jpeg|png)$/.test(mime));
   return "data:"+mime+";base64,"+Buffer.from(await response.arrayBuffer()).toString("base64");
  };
  const full=await bytes(detail.imageUrls[0]),thumb=await bytes(detail.thumbUrls[0]);
  if(p===products[0])settings.coverPhoto=full;
  for(const record of [p,detail])Object.assign(record,{images:[full],mainImageUrl:full,mainImageThumbUrl:thumb,thumbUrls:[thumb],absThumbUrls:[thumb],imageUrls:[full],absImageUrls:[full]});
  data[key]=detail;
  const z=detail.zoom?.[0];
  if(z){
   assert(/^[a-f0-9-]+$/.test(z.id));
   for(let level=0;level<=z.maxLevel;level++){
    const span=512*2**(z.maxLevel-level);
    for(let x=0;x<Math.ceil(z.width/span);x++)for(let y=0;y<Math.ceil(z.height/span);y++){
     const tile=await get("/api"+key+"/zoom/0/"+[z.id,level,x,y].join("/"));
     fs.writeFileSync(join(output,[z.id,level,x,y].join("-")+".webp"),Buffer.from(await tile.arrayBuffer()),{flag:"wx"});
    }
   }
  }
 }
}finally{child.kill();await done;fs.rmSync(home,{recursive:true,force:true})}
for(const k of Object.keys(process.env))if(!["HOME","PATH","TMPDIR","LANG"].includes(k))delete process.env[k];
process.env.VITE_PREVIEW_MODE="true";
process.chdir(root);
await build({root,envDir:false,base:prefix,build:{outDir:output,emptyOutDir:false},plugins:[{
 name:"static-review",enforce:"pre",
 transform(code,id){
  if(id.endsWith("/src/pages/ProductDetail.jsx"))return code.replace(">ISOLABELLART</span>",">{remoteSettings?.storeName || 'Bancarella'}</span>");
  if(id.endsWith("/src/components/Footer.jsx"))return code.replace(/<span aria-hidden="true">·<\/span>\s*<Link\s+to="\/admin"[\s\S]*?<\/Link>/,"");
  if(id.endsWith("/src/main.jsx")){
   code=code.replace("BrowserRouter,","HashRouter as BrowserRouter,").replace(/const AdminApp = .*;/,"");
   const start=code.indexOf("<Routes>"),end=code.indexOf("</Routes>");
   assert(start>0&&end>start);
   return code.slice(0,start)+"<App />"+code.slice(end+9);
  }
  if(id.endsWith("/src/services/api.js"))return code+`
  let snapshot;
  api.defaults.adapter=async config=>{
   if(config.method!=="get")throw Error("Read-only preview");
   snapshot??=fetch("${prefix}catalog.json",{credentials:"omit",redirect:"error"}).then(r=>r.json());
   const all=await snapshot,key=config.url.split("?")[0];
   return {config,status:200,statusText:"OK",headers:{"content-type":"application/json"},data:structuredClone(Object.hasOwn(all,key)?all[key]:{})};
  };`;
  if(id.endsWith("/src/store/settings.jsx"))return code.replace('if(import.meta.env.VITE_LOCAL_STUDIO==="true")return;', "return;").replace(/const CACHE_KEY = .*;/,'const CACHE_KEY="bc-static-62";');
  if(id.endsWith("/src/components/DeepZoom.jsx"))return code.replace('[path,source.id,level,x,y].join("/")','"'+prefix+'"+[source.id,level,x,y].join("-")+".webp"');
 },
 transformIndexHtml(html){return html.replace("Lightning Shop","Bancarella").replace(/<link rel="preconnect"[^>]+>/g,"").replace("<head>",`<head><meta name="robots" content="noindex,nofollow"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src 'none'; form-action 'none'; base-uri 'none'">`)}
}]});
if(prefix==="/")for(const file of ["isolabellart-logo.webp","studio-atelier.webp"])fs.rmSync(join(output,"bancarella",file),{force:true});
fs.writeFileSync(join(output,"catalog.json"),JSON.stringify(data),{flag:"wx"});
console.log("Synthetic static storefront ready",data["/products"].length);
