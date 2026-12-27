import {publicNoticeKey} from "./commercial.js";
// Offline builder. Run against a clean materialized checkout with locked server dependencies.
import fs from "node:fs";
import {resolve,join,relative} from "node:path";
import {sign,createHash,createPublicKey} from "node:crypto";
import {createGzip} from "node:zlib";
import {pipeline} from "node:stream/promises";
import {inventory} from "./runtime-release.js";
import {safeName,put,platformLibc,validate} from "./release-feed.js";
import {edition} from "./edition.js";
import {pathToFileURL} from "node:url";
export async function pack({source,output,sequence,from=[edition],notes,issued,privateKeys,history=[],anchor,offer,noticeKey,target=edition}){
 if(offer!==undefined&&(target!=="Bancarella"||offer!=="/bancarella-plus"))throw Error("Invalid optional release link");
 const keys=privateKeys.map(k=>createPublicKey(k).export({type:"spki",format:"pem"}));
 if(noticeKey!==undefined){
  if(target!=="Bancarella"||offer!==undefined)throw Error("Invalid delegation");
  publicNoticeKey(noticeKey,[...keys,...(anchor||[]),...history.flatMap(h=>JSON.parse(h.signed).keys)]);
 }
 fs.mkdirSync(output,{recursive:true,mode:0o700});
 const work=fs.mkdtempSync(join(output,"build-"));
 try{
  const dir=join(work,"payload");
  const copy=name=>fs.cpSync(join(source,name),join(dir,name),{recursive:true,filter:p=>{
   const rel=relative(source,p);
   if(rel.split("/").some(n=>[".bin",".cache",".vite",".package-lock.json"].includes(n)))return false;
   if(fs.lstatSync(p).isSymbolicLink())throw Error("Unexpected symlink");
   return true;
  }});
  for(const name of ["client/dist","client/src","client/package.json","client/package-lock.json","server/node_modules","server/onchain"])copy(name);
  for(const name of fs.readdirSync(join(source,"server"))){
   if(name==="update-keys.json")continue;
   if(/\.(m?js|json)$/.test(name)||fs.existsSync(join(source,"server",name,"package.json"))||fs.existsSync(join(source,"server",name,"operations.js")))copy("server/"+name);
  }
  for(const n of ["LICENSE","LICENSE.md","NOTICE","COPYING","CORE-REVISION"])if(fs.existsSync(join(source,n)))fs.copyFileSync(join(source,n),join(dir,"server",n));
  put(join(dir,"server"),"update-keys.json",keys);
  // Carry the client dependency notices alongside compiled assets.
  const notices=[];
  const client=join(source,"client");
  for(const [name,meta] of Object.entries(JSON.parse(fs.readFileSync(join(client,"package-lock.json"))).packages)){
   if(!name||meta.dev||!name.startsWith("node_modules/")||name.includes(".."))continue;
   const p=join(client,name);
   if(!fs.existsSync(p))continue;
   notices.push([name,meta.version,meta.license].join(" "));
   for(const f of fs.readdirSync(p).sort())if(/^(licen[cs]e|copying|notice)([.-].*)?$/i.test(f)&&fs.lstatSync(join(p,f)).isFile())notices.push(fs.readFileSync(join(p,f),"utf8"));
  }
  if(!notices.length)throw Error("Materialize locked client dependencies before packaging");
  fs.writeFileSync(join(dir,"client/dist/THIRD-PARTY.txt"),notices.join("\n"));
  const files=[];
  function visit(p){
   for(const name of fs.readdirSync(p).sort()){
    const file=join(p,name),s=fs.lstatSync(file);
    if(s.isDirectory())visit(file);
    else{
     const path=relative(dir,file),mode=s.mode&73?493:420;
     if(!safeName(path)||!s.isFile())throw Error("Unsupported file "+path);
     fs.chmodSync(file,mode);files.push([path,s.size,mode]);
    }
   }
  }
  visit(dir);
  async function* records(){
   const header=Buffer.from(JSON.stringify(files)),prefix=Buffer.alloc(4);prefix.writeUInt32BE(header.length);
   yield prefix;yield header;
   for(const [path] of files)yield fs.readFileSync(join(dir,path));
  }
  const file=join(work,"bundle");
  await pipeline(records(),createGzip({level:3}),fs.createWriteStream(file,{flags:"wx"}));
  const archive=createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  const signed=JSON.stringify({id:"runtime",format:1,api:1,migration:"none",schema:1,edition:target,offer,noticeKey,from,sequence,channel:"stable",notes,issued,expires:issued+29*86400000,os:process.platform,arch:process.arch,node:process.versions.node.split(".")[0],abi:process.versions.modules,libc:platformLibc(),digest:inventory(dir),archive,bytes:fs.statSync(file).size});
  const envelope={signed,signatures:privateKeys.map(k=>sign(null,Buffer.from(signed),k).toString("base64")),history};
  validate(output,anchor||keys,envelope);
  const dest=join(output,archive+".bcr");
  if(!fs.existsSync(dest))fs.renameSync(file,dest);
  else if(createHash("sha256").update(fs.readFileSync(dest)).digest("hex")!==archive)throw Error("Archive conflict");
  return envelope;
 }finally{fs.rmSync(work,{recursive:true,force:true})}
}
if(pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [folder,config]=process.argv.slice(2);
 const output=resolve(folder),meta=JSON.parse(fs.readFileSync(config));
 const privateKeys=meta.signers.map(p=>{if(fs.statSync(p).mode&63)throw Error("Private key permission");return fs.readFileSync(p)});
 if(fs.existsSync(join(output,"catalog.json")))throw Error("Use new output directory");
 const envelope=await pack({...meta,output,source:resolve(import.meta.dirname,".."),target:edition,privateKeys});
 put(output,"catalog.json",[envelope]);
}
