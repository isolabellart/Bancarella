// Public static demonstration only. State lives in this page's memory.
// No network, server, credentials, actual payment or persistent customer data.
import {suggestion,equivalent,convert,manual,steps,currencies} from "./valuationMath.js";
const defaults={enabled:false,mode:"fixed",currency:"EUR",artist:false,coefficient:"6",minutes:15,hours:24,threshold:"5",maxHours:48,step:1000,source:"mempool"};
const rates={EUR:"78000",USD:"82000",CHF:"74000",GBP:"65000",CAD:"113000",AUD:"127000",JPY:"12000000"};
let config={...defaults},revision=0,serial=0,backups=[];
let works=[
  {id:"demo1",title:"Demo 01",widthCm:50,heightCm:40,priceSats:750000,mode:"fixed",amount:null,base:null},
  {id:"demo2",title:"Demo 02",widthCm:50,heightCm:50,priceSats:20000,mode:"fixed",amount:null,base:null},
  {id:"demo3",title:"Demo 03",widthCm:40,heightCm:60,priceSats:30000,mode:"fixed",amount:null,base:null}
];
const safe=fn=>{try{return fn()}catch{return null}};
const token=w=>JSON.stringify(w);
const fail=(code="INVALID")=>{throw Object.assign(Error(code),{response:{data:{error:code}}})};
function snapshot(){
  const latest={source:"studio",time:Date.now(),rate:rates[config.currency]};
  const rows=works.map(w=>({...w,token:token(w),suggested:config.artist?safe(()=>suggestion(w.widthCm,w.heightCm,config.coefficient,config.currency)):null,current:equivalent(w.priceSats,latest.rate,config.currency)}));
  return {config:{...config},revision:String(revision),latest,studio:true,stale:false,self:false,kraken:false,rows:rows.filter(w=>w.mode==="fixed"),allRows:rows,active:rows.filter(w=>w.mode!=="fixed").length,backups:backups.map(b=>({id:b.id,created:b.created,count:b.before.length}))};
}
const response=()=>({data:structuredClone(snapshot())});
export default {
  async get(path){if(path!=="/admin/valuation?catalog=1"&&path!=="/admin/valuation")fail();return response()},
  async put(path,body){
    if(path!=="/admin/valuation"||body.revision!==String(revision))fail("CONFLICT");
    const c=body.config;
    if(!currencies.includes(c.currency)||!steps.includes(c.step)||!["fixed","dynamic","hybrid"].includes(c.mode)||!safe(()=>suggestion(1,1,c.coefficient,c.currency)))fail();
    if(works.some(w=>w.mode!=="fixed")&&(!c.enabled||c.currency!==config.currency))fail("ACTIVE");
    config={...c};revision++;return response();
  },
  async post(path,body){
    if(!body.confirm)fail();
    if(path==="/admin/valuation/convert"){
      if(!config.enabled||body.revision!==String(revision)||body.rate!==rates[config.currency]||!["manage","rate","convert"].includes(body.operation)||!["dynamic","hybrid"].includes(body.mode)||!body.rows.length||new Set(body.rows.map(r=>r.id)).size!==body.rows.length)fail("CONFLICT");
      const id=String(++serial);
      const before=[],after=[];
      for(const row of body.rows){
        const w=works.find(x=>x.id===row.id);
        if(!w||token(w)!==row.token)fail("CONFLICT");
        if(body.operation==="rate"&&(w.mode==="fixed"||row.amount!==w.amount))fail("CONFLICT");
        const mode=w.mode==="fixed"?body.mode:w.mode;
        const base=mode==="hybrid"?(w.mode==="hybrid"?w.base:w.priceSats):null;
        const sats=convert(row.amount,body.rate,config.currency,config.step);
        const priceSats=mode==="hybrid"?Math.max(sats,manual(base)):sats;
        if(priceSats!==row.priceSats)fail("CONFLICT");
        before.push({...w});after.push({...w,mode,base,amount:row.amount,priceSats,version:id});
      }
      works=works.map(w=>after.find(a=>a.id===w.id)||w);
      backups.unshift({id,created:Date.now(),before});
    }else if(path==="/admin/valuation/restore"){
      const b=backups.find(b=>b.id===body.id);
      if(!b||b.before.some(w=>works.find(x=>x.id===w.id)?.version!==b.id))fail("CONFLICT");
      works=works.map(w=>b.before.find(x=>x.id===w.id)||w);
      backups=backups.filter(x=>x.id!==b.id);
    }else fail();
    return response();
  }
};
