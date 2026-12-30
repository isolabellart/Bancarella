// Rebuild the static /Bancarella/ storefront from a new, temporary Studio only.
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {once} from "node:events";
import fs from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {adapt} from "./demo-transform.mjs";
import {build} from "vite";
import assert from "node:assert/strict";
import sharp from "../server/node_modules/sharp/dist/index.mjs";
import {edition} from "../server/edition.js";
assert.equal(edition,"Bancarella");
process.umask(0o077);
const explore=process.argv[4]==="explore";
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
 settings.logoDark=settings.logo;
 // Preserve the brand geometry, alpha and orange accents; only the neutral ivory ink changes.
 const {data:ink,info}=await sharp(join(root,"public/bancarella/bancarella.webp")).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 for(let i=0;i<ink.length;i+=4){
  const [r,g,b]=ink.subarray(i,i+3);
  const neutral=Math.max(r,g,b)-Math.min(r,g,b)<35&&Math.min(r,g,b)>140;
  if(neutral){ink[i]=35;ink[i+1]=35;ink[i+2]=35;}
 }
 settings.logoLight="data:image/webp;base64,"+(await sharp(ink,{raw:info}).webp({lossless:true}).toBuffer()).toString("base64");
 Object.assign(settings,{heroPhoto:"",nostrCommentsEnabled:false,homepageThoughtsEnabled:false,heroEyebrow:"",heroEyebrowIt:""});
 data["/public-settings"]=settings;
 data["/nostr/me"]={loggedIn:false};
 data["/public/nostr-testimonials"]={testimonials:[]};
 data["/public/preview-comments-settings"]={enabled:false};
 // These are actual Studio-supported settings, not new navigation or layout.
 Object.assign(settings,{displayFont:"space-grotesk",bodyFont:"dm-sans",atelier:{fonts:true,theme:"dark",accent:"#f7931a",
  menu:["home","gallery","about","commissions","search","shipping","testimonials","thoughts"].map(id=>({id,hidden:["commissions","testimonials","thoughts"].includes(id)})),
  copy:{en:{gallery:"Catalogue",about:"About",selected:"Featured products",searchHint:"Search by product name…",galleryTitle:"Catalogue",gallerySubtitle:"Explore the sample shop",purchaseArtworkLabel:"Add to cart"},
        it:{gallery:"Catalogo",about:"Chi siamo",selected:"Prodotti in evidenza",searchHint:"Cerca per nome del prodotto…",galleryTitle:"Catalogo",gallerySubtitle:"Esplora il negozio dimostrativo",purchaseArtworkLabel:"Aggiungi al carrello"}}},
  heroEyebrow:"Independent commerce · Bitcoin",heroEyebrowIt:"Commercio indipendente · Bitcoin",heroDescription:"An independent online shop, powered by Bitcoin. Explore a sample catalogue built with Bancarella.",
  heroDescriptionIt:"Un negozio indipendente, alimentato da Bitcoin. Esplora il catalogo dimostrativo creato con Bancarella.",
  heroPrimaryCtaLabel:"Explore catalogue",heroPrimaryCtaLabelIt:"Esplora il catalogo",heroPrimaryCtaHref:"/gallery",
  heroSecondaryCtaLabel:"About Bancarella",heroSecondaryCtaLabelIt:"Scopri Bancarella",heroSecondaryCtaHref:"/about",
  heroPhotoCaption:"Independent commerce",heroPhotoCaptionIt:"Commercio indipendente",
  manifestoQuote:"Your shop. Your Bitcoin. Your freedom.",manifestoQuoteIt:"Il tuo negozio. I tuoi Bitcoin. La tua libertà.",
  aboutTitle:"About Bancarella",aboutTitleIt:"Scopri Bancarella",aboutEyebrow:"Independent commerce",aboutEyebrowIt:"Commercio indipendente",
  aboutNoteHeading:"A shop of your own",aboutNoteHeadingIt:"Un negozio tutto tuo",
  aboutBody:"A fictional catalogue demonstrating the existing free Bitcoin-only storefront. No items are for sale in this demo.",
  aboutBodyIt:"Un catalogo immaginario che mostra la vetrina gratuita Bitcoin-only. Nessun articolo è realmente in vendita."});
 const uri=bytes=>"data:image/webp;base64,"+bytes.toString("base64");
 const asset=name=>fs.readFileSync(join(root,"demo-assets",name+".webp"));
 settings.coverPhoto=uri(asset("hero"));
 const products=await (await get("/api/products")).json();
 assert(products.length===7&&products.every(p=>/^Demo 0[1-7]$/.test(p.title)&&!p.hidden));
 const examples=[
  ["Notebook · Orange","Agenda con copertina in tela","Clothbound notebook","notebook",18000,"for_sale"],
  ["Leather wallet","Portafoglio in pelle","Leather wallet","wallet",38000,"for_sale"],
  ["Honey & olive oil","Miele e olio d’oliva","Honey and olive oil","food",26000,"for_sale"],
  ["Ceramic mug","Tazza in ceramica","Handmade stoneware mug","mug",21000,"for_sale"],
  ["Woven tote","Borsa e accessorio in tessuto","Woven tote and pouch","bag",29000,"for_sale"],
  ["Terracotta bowl","Ciotola in terracotta","Glazed ceramic bowl","bowl",0,"sold"],
  ["Notebook · Archive","Agenda della collezione precedente","Previous notebook collection","notebook",0,"personal_collection"]
 ];
 data["/products"]=products;
 for(const [i,p] of products.entries()){
  const [title,it,en,name,price,artworkStatus]=examples[i],key="/products/"+p.id;
  const detail=await (await get("/api"+key+"?images=urls")).json();
  const image=asset(name),thumb=uri(await sharp(image).resize(250).webp({quality:80}).toBuffer()),full=uri(image);
  const available=artworkStatus==="for_sale", {width,height}=await sharp(image).metadata();
  for(const record of [p,detail])Object.assign(record,{title,subtitle:en,subtitleTranslations:{en,it},description:en,descriptionTranslations:{en,it},longDescription:"",artworkStatus,
   available,isUnique:false,quantityAvailable:available?6:0,maxQuantity:available?6:0,priceSats:available?price:null,
   showDimensions:false,widthCm:0,heightCm:0,depthCm:0,imageAspectRatio:width/height,
   images:[full],mainImageUrl:full,mainImageThumbUrl:thumb,thumbUrls:[thumb],absThumbUrls:[thumb],imageUrls:[full],absImageUrls:[full],zoom:[null]});
  if(explore){
   for(const field of ["featuredProductId","featuredProductId2"])if(settings[field]===p.id)settings[field]="demo-"+(i+1);
   for(const record of [p,detail])Object.assign(record,{id:"demo-"+(i+1),createdAt:7-i,displayOrder:7-i,imageVersion:"demo-"+(i+1)});
   data["/products/"+p.id]=detail;
  }else data[key]=detail;
  // Genuine image pyramid at the available source resolution; no fabricated high-resolution detail.
  if(i===0||i===1){
   const z={id:"63"+String(i).padStart(2,"0"),width,height,maxLevel:Math.ceil(Math.log2(Math.max(width,height)))};
   detail.zoom=[z];p.zoom=[z];
   for(let level=0;level<=z.maxLevel;level++){
    const scale=2**(z.maxLevel-level),w=Math.ceil(width/scale),h=Math.ceil(height/scale);
    const resized=await sharp(image).resize(w,h,{fit:"fill"}).webp({lossless:true}).toBuffer();
    for(let y=0;y<Math.ceil(h/512);y++)for(let x=0;x<Math.ceil(w/512);x++){
     const left=Math.max(0,x*512-1),top=Math.max(0,y*512-1);
     const tile={left,top,width:Math.min(w,(x+1)*512+1)-left,height:Math.min(h,(y+1)*512+1)-top};
     fs.writeFileSync(join(output,[z.id,level,x,y].join("-")+".webp"),await sharp(resized).extract(tile).webp({quality:90}).toBuffer(),{flag:"wx"});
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
  if(explore){
   if(id.includes("/src/admin/"))code=code.replaceAll('href="/admin/','href="#/admin/');
   const adapted=adapt(code,id);
   if(adapted!==undefined)return adapted;
   if(id.endsWith("/src/pages/ProductDetail.jsx"))code=code.replace("new URL(`/product/","new URL(`/#/product/");
   if(id.endsWith("/src/main.jsx"))return 'import DemoBar from "../demo-bar.jsx";\n'+code.replace("BrowserRouter,","HashRouter as BrowserRouter,").replace("<BrowserRouter>","<BrowserRouter><DemoBar/>");
   if(id.endsWith("/src/services/api.js"))return 'import {demoApi} from "../../demo-api.js";\n'+code+'\ndemoApi(api,'+JSON.stringify(prefix)+');';
   if(id.endsWith("/src/admin/AdminApp.jsx"))return code.replace("<Login />",'<Navigate to="/admin/dashboard" replace/>').replace("{ Routes,", "{ Navigate, Routes,");
   if(id.endsWith("/src/admin/i18n.jsx")||id.endsWith("/src/store/storefrontLanguage.jsx"))return code.replace(/(localStorage.setItem\([^;]+;)/,'$1 window.dispatchEvent(new Event("demo-lang"));');
   if(id.endsWith("/src/admin/StudioEditor.jsx"))return code.replace('src="/?atelierPreview=1"','src="'+prefix+'?atelierPreview=1"');
   if(id.endsWith("/src/admin/Products.jsx"))return code.replace("JPEG · PNG · WebP · TIFF · 32 MiB · 80 MP","Demo · JPEG · PNG · WebP · 32 MiB · 1280 px").replace("Studio salva la bozza sul Mac.","Demo.").replace("Studio saves this draft on your Mac.","Demo.");
   if(id.endsWith("/src/components/Footer.jsx"))return code.replace('to="/admin"','to="/admin/dashboard"');
  }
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
  if(id.endsWith("/src/store/settings.jsx"))return code.replace('if(import.meta.env.VITE_LOCAL_STUDIO==="true")return;', "return;").replace(/const CACHE_KEY = .*;/,'const CACHE_KEY="bc-static-final-prep";');
  if(id.endsWith("/src/components/DeepZoom.jsx"))return code.replace('[path,source.id,level,x,y].join("/")','"'+prefix+'"+[source.id,level,x,y].join("-")+".webp"');
 },
 transformIndexHtml(html){
 if(explore)html=html.replace("<head>",`<head><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="connect-src 'self'; object-src 'none'; frame-src 'self'; form-action 'none'; base-uri 'none'">`);
 return html.replace("Lightning Shop","Bancarella").replace(/<link rel="preconnect"[^>]+>/g,"").replace("<head>",`<head><meta name="robots" content="noindex,nofollow"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src ${explore?"'self'":"'none'"}; form-action 'none'; base-uri 'none'">`)}
}]});
if(prefix==="/")for(const file of ["isolabellart-logo.webp","studio-atelier.webp"])fs.rmSync(join(output,"bancarella",file),{force:true});
// Carry each original asset only once, preserving its bytes.
const images=[],lookup=new Map();
const records=JSON.stringify(data,(_,v)=>{
 if(typeof v!=="string"||!v.startsWith("data:image/"))return v;
 if(!lookup.has(v)){lookup.set(v,images.length);images.push(v)}
 return {$sample:lookup.get(v)};
});
fs.writeFileSync(join(output,"catalog.json"),JSON.stringify(explore?{records,images}:data),{flag:"wx"});
console.log("Synthetic static storefront ready",data["/products"].length);
