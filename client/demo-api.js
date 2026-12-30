// Only injected in the static demo. The synthetic catalogue is mutable in memory only.
export function demoApi(api,prefix){
 const fixture=fetch(prefix+"catalog.json",{credentials:"omit",redirect:"error"}).then(r=>r.json());
 const orders=[{id:"DEMO-001",createdAt:Date.now(),status:"PAID",totalSats:18000,subtotalSats:18000,
  paymentMethod:"lightning",shippingSats:0,name:"Demo",country:"IT",items:[{title:"Notebook · Orange",qty:1,priceSats:18000}]}];
 api.defaults.adapter=async config=>{
  const all=await fixture,products=all["/products"],shop=all["/public-settings"];
  const [key,params]=config.url.split("?"),q=new URLSearchParams(params);
  const ok=data=>({config,status:200,statusText:"OK",headers:{"content-type":"application/json"},data:structuredClone(data)});
  const item=products.find(p=>key==="/admin/products/"+p.id);
  if(config.method==="get"){
   if(item)return ok(all["/products/"+item.id]);
   if(key==="/admin/me")return ok({loggedIn:true});
   if(key==="/admin/config")return ok({lang:localStorage.getItem("ls-storefront-language")||"en"});
   if(key==="/admin/settings")return ok(shop);
   if(key==="/admin/overview")return ok({products:products.filter(p=>p.available&&!p.hidden).length,orders:orders.filter(o=>o.status!=="SHIPPED").length,edition:"Bancarella",studio:true,services:{}});
   if(key==="/admin/products"){
    const items=products.filter(p=>p.title.toLowerCase().includes((q.get("search")||"").toLowerCase()));
    return ok({items,total:items.length,page:1,totalPages:1});
   }
   if(key==="/products")return ok(products.filter(p=>!p.hidden));
   if(key==="/admin/orders")return ok(orders);
   if(key==="/admin/updates")return ok({available:false,edition:"Bancarella",web:0,packing:0});
   if(key==="/admin/security")return ok({sessions:[],events:[],recovery:{reminder:7},protectedPin:true,enabled:false});
   if(key==="/admin/analytics")return ok({policy:{enabled:false,days:30},days:[],products:[],pages:[],devices:[],sources:[]});
   if(key==="/admin/digital")return ok({enabled:false,assets:[]});
   return ok(Object.hasOwn(all,key)?all[key]:{});
  }
  if(key==="/admin/logout"){location.hash="#/";return ok({ok:true})}
  const data=JSON.parse(config.data||"{}");
  if(config.method==="put"&&item){
   for(const name of ["hidden","available","title","subtitle","description","priceSats","artworkStatus"]){
    if(!Object.hasOwn(data,name)||!["string","number","boolean"].includes(typeof data[name]))continue;
    if(name==="title"&&(typeof data.title!=="string"||!data.title.trim()))throw Error("Invalid title");
    item[name]=all["/products/"+item.id][name]=data[name];
   }
   return ok(item);
  }
  if(config.method==="put"&&key==="/admin/settings"){
   const names=["storeName","heroTitleLine","heroTitleAccent","heroDescription","heroDescriptionIt"];
   if(Object.keys(data).some(k=>!names.includes(k)||typeof data[k]!=="string"))throw Error("Simulation only");
   Object.assign(shop,data);return ok(shop);
  }
  throw Error("Unavailable in the static demo");
 };
}
