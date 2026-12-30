// Imported only by the opt-in Pages build. No network adapter, account or payment provider.
const storage="bc-demo-v1";
const italian=()=>localStorage.getItem("bc-admin-lang")==="it";
const unavailable=()=>{throw Error(italian()?"Operazione non disponibile nella demo.":"Unavailable in this demo.")};

async function photo(file){
 if(!(file instanceof Blob)||!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>32*1024*1024)unavailable();
 const bitmap=await createImageBitmap(file);
 try{
  const scale=Math.min(1,1280/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement("canvas");
  const width=canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  const height=canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext("2d").drawImage(bitmap,0,0,width,height);
  const thumbnail=canvas.toDataURL("image/webp",.86);
  return {token:thumbnail,thumbnail,width,height,bytes:Math.floor(thumbnail.split(",")[1].length*3/4),tileCount:0};
 }finally{bitmap.close()}
}

export function demoApi(api,prefix){
 const fixture=fetch(prefix+"catalog.json",{credentials:"omit",redirect:"error",cache:"no-cache"}).then(async r=>{
  if(!r.ok)throw Error("Demo catalogue");
  const {records,images}=await r.json();
  const original=new Map(images.map((v,i)=>[v,i]));
  // Store shared images just once. Never persist checkout form data or authentication fields.
  function pack(value){
   const extra=[],index=new Map();
   const body=JSON.stringify(value,(_,v)=>{
    if(typeof v!=="string"||!v.startsWith("data:image/"))return v;
    if(original.has(v))return {$sample:original.get(v)};
    if(!index.has(v)){index.set(v,extra.length);extra.push(v)}
    return {$local:index.get(v)};
   });
   return JSON.stringify({body,extra});
  }
  function unpack({body,extra}){
   return JSON.parse(body,(_,v)=>Number.isInteger(v?.$sample)?images[v.$sample]:Number.isInteger(v?.$local)?extra[v.$local]:v);
  }
  const all=unpack({body:records,extra:[]});
  const initial={products:all["/products"].map(p=>all["/products/"+p.id]),shop:all["/public-settings"],
   orders:[{id:"DEMO-001",createdAt:Date.now(),status:"PAID",totalSats:18000,subtotalSats:18000,
    paymentMethod:"lightning",shippingSats:0,name:"Demo",country:"IT",items:[{title:"Notebook · Orange",qty:1,priceSats:18000}]}],
   updates:{available:true,edition:"Bancarella",web:0,packing:0,modules:{}},reminder:7};
  let state=initial;
  try{const saved=sessionStorage.getItem(storage);if(saved)state=unpack(JSON.parse(saved))}catch{}
  return {all,state,pack,unpack};
 });
 let snapshot,isolated;
 api.defaults.adapter=async config=>{
  const ctx=await fixture,{all,state,pack,unpack}=ctx;
  const {products,shop,orders,updates}=state;
  const [key,query]=config.url.split("?"),q=new URLSearchParams(query),method=config.method;
  const ok=data=>({config,status:200,statusText:"OK",headers:{"content-type":"application/json"},data:structuredClone(data)});
  const item=products.find(p=>key==="/admin/products/"+p.id||key==="/products/"+p.id);
  if(method==="get"){
   if(item&&(key.startsWith("/admin/")||!item.hidden))return ok(item);
   if(key.startsWith("/products/"))unavailable();
   if(key==="/admin/me")return ok({loggedIn:true});
   if(key==="/admin/config")return ok({lang:localStorage.getItem("ls-storefront-language")||"en"});
   if(key==="/admin/settings"||key==="/public-settings")return ok(shop);
   if(key==="/admin/overview")return ok({products:products.filter(p=>p.available&&!p.hidden).length,orders:orders.filter(o=>o.status!=="SHIPPED").length,edition:"Bancarella",studio:true,services:{}});
   if(key==="/admin/products"){
    const items=products.filter(p=>p.title.toLowerCase().includes((q.get("search")||"").toLowerCase()));
    const page=Number(q.get("page"))||1,size=Number(q.get("pageSize"))||24;
    return ok({items:items.slice((page-1)*size,page*size),total:items.length,page,totalPages:Math.max(1,Math.ceil(items.length/size))});
   }
   if(key==="/products")return ok(products.filter(p=>!p.hidden));
   if(key==="/admin/orders")return ok(orders);
   if(key.startsWith("/demo/order/"))return ok(orders.find(o=>o.id===key.split("/").pop())||null);
   if(key==="/admin/updates")return ok(updates);
   if(key==="/admin/updates/packing-list")return ok(orders.filter(o=>["PAID","PREPARATION"].includes(o.status)).map(o=>({order:o.id,items:o.items})));
   if(key==="/admin/security")return ok({sessions:[],events:[],recovery:{reminder:state.reminder,lastBackup:snapshot&&JSON.stringify(snapshot.meta)},protectedPin:true,enabled:false});
   if(key==="/admin/valuation")return ok({config:{enabled:false,artist:false,currency:"EUR",mode:"fixed",coefficient:"1",step:1,source:"mempool"},active:0,backups:[],allRows:[],stale:true});
   if(key==="/admin/analytics")return ok({policy:{enabled:false,days:30},days:[],products:[],pages:[],devices:[],sources:[]});
   if(key==="/admin/digital")return ok({enabled:false,assets:[]});
   return ok(Object.hasOwn(all,key)?all[key]:{});
  }
  if(key==="/admin/logout"){location.hash="#/";return ok({ok:true})}
  if(key==="/admin/artwork")return ok(await photo(config.data));
  const data=typeof config.data==="string"?JSON.parse(config.data):{};
  const next=structuredClone(state);
  function commit(value){
   try{sessionStorage.setItem(storage,pack(next))}
   catch{throw Error(italian()?"Spazio demo esaurito. Riduci le immagini.":"Demo storage full. Use smaller images.")}
   ctx.state=next;
   return ok(value);
  }
  if(key==="/demo/order"){
   const lines=data.items.map(({productId,qty})=>{
    const p=next.products.find(x=>x.id===productId);
    if(!p?.available||p.hidden||!Number.isSafeInteger(qty)||qty<1||qty>(p.quantityAvailable??Infinity))unavailable();
    if(p.quantityAvailable!=null){
     p.maxQuantity=p.quantityAvailable-=qty;
     if(!p.maxQuantity){p.available=false;p.artworkStatus="sold"}
    }
    return {productId,qty,title:p.title,priceSats:p.priceSats};
   });
   const subtotal=lines.reduce((s,p)=>s+p.qty*p.priceSats,0);
   if(!lines.length||!Number.isSafeInteger(data.total)||data.total<subtotal)unavailable();
   const id="DEMO-"+String(orders.length+1).padStart(3,"0");
   next.orders.unshift({id,createdAt:Date.now(),status:"PAID",paymentMethod:data.method,items:lines,name:"Demo",country:"IT",subtotalSats:subtotal,totalSats:data.total,shippingSats:data.total-subtotal});
   return commit({id});
  }
  if(key==="/admin/products/reorder"){
   const rank=new Map(data.order.map((id,i)=>[id,i]));
   next.products.sort((a,b)=>rank.get(a.id)-rank.get(b.id));
   next.products.forEach((p,i)=>p.displayOrder=next.products.length-i);
   return commit({ok:true});
  }
  if(method==="delete"&&item){
   next.products=next.products.filter(p=>p.id!==item.id);
   return commit({ok:true});
  }
  if((method==="put"&&item)||(method==="post"&&key==="/admin/products")){
   const p=item?next.products.find(x=>x.id===item.id):{id:crypto.randomUUID(),createdAt:Date.now(),hidden:false};
   if(!item)next.products.unshift(p);
   for(const name of "title subtitle longDescription subtitleTranslations descriptionTranslations priceSats valuation artworkStatus isUnique quantityAvailable mainImageIndex hidden available widthCm heightCm depthCm showDimensions shippingZoneOverrides".split(" ")){
    if(Object.hasOwn(data,name))p[name]=data[name];
   }
   if(!p.title?.trim())unavailable();
   if(data.images){
    const photos=data.images.map(src=>{
     if(/^keep:\d+$/.test(src)){
      const i=Number(src.slice(5));
      return {url:item.images[i],thumb:item.thumbUrls[i],zoom:item.zoom[i]};
     }
     if(!/^data:image\/(webp|jpeg|png);base64,/.test(src))unavailable();
     return {url:src,thumb:src,zoom:null};
    });
    const main=photos[p.mainImageIndex];
    if(!main?.url)unavailable();
    p.images=p.imageUrls=p.absImageUrls=photos.map(x=>x.url);
    p.absThumbUrls=p.thumbUrls=photos.map(x=>x.thumb);
    p.zoom=photos.map(x=>x.zoom);
    p.mainImageUrl=main.url;p.mainImageThumbUrl=main.thumb;p.imageCount=photos.length;
    p.description=p.subtitle;p.maxQuantity=p.quantityAvailable;
    const img=new Image();img.src=main.url;await img.decode();
    p.imageAspectRatio=img.naturalWidth/img.naturalHeight;
   }
   return commit(p);
  }
  if(method==="put"&&key==="/admin/settings"){
   for(const [name,value] of Object.entries(data)){
    if((!Object.hasOwn(shop,name)&&!/^notifyEmail(?:Subject|Body)_(PAID|PREPARATION|SHIPPED)$/.test(name))||/^(?:nostr|embed|lightning|payment|studio|aboutNostr)/i.test(name))unavailable();
    next.shop[name]=value;
   }
   return commit(next.shop);
  }
  const order=next.orders.find(o=>key==="/admin/orders/"+o.id+"/status");
  if(order&&["PREPARATION","SHIPPED","PAID"].includes(data.status)){
   order.status=data.status;
   if(data.status==="SHIPPED")Object.assign(order,{courier:"Demo",tracking:"DEMO-TRACKING"});
   return commit(order);
  }
  if(key==="/admin/updates/apply"){
   const slot=data.slot==="packing-list"?"packing":"web",previous=updates[slot];
   const active=data.operation==="install"?previous+1:Math.max(0,previous-1);
   next.updates[slot]=active;
   next.updates.modules[slot]={id:crypto.randomUUID(),at:Date.now(),revision:1,slot:data.slot,previous,active,sequence:active,
     phase:({disable:"disabled",rollback:"rollback",install:"installed"})[data.operation]};
   return commit({ok:true});
  }
  if(key==="/admin/recovery/reminder"){next.reminder=data.days;return commit({ok:true})}
  if(key==="/admin/recovery/backup"){
   const copy=pack(state);
   snapshot={copy,meta:{utc:new Date().toISOString(),bytes:new Blob([copy]).size}};
   return ok(snapshot.meta);
  }
  if(snapshot&&["/admin/recovery/verify","/admin/recovery/stage"].includes(key)){
   const restored=unpack(JSON.parse(snapshot.copy));
   if(pack(restored)!==snapshot.copy)unavailable();
   if(key.endsWith("stage"))isolated=restored;
   return ok({...snapshot.meta,stage:key.endsWith("stage")?isolated.products.length+" · "+isolated.orders.length:""});
  }
  unavailable();
 };
}
