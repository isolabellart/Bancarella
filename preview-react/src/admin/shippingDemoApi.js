// Browser-only demo; no live API, real customers, or payment provider.
import {CONTINENT_GROUPS} from "../constants/continents.js";
import {convert,decimal,equivalent,manual,currencies} from "./valuationMath.js";
const rates={EUR:"78000",USD:"82000",CHF:"74000",GBP:"65000",CAD:"113000",AUD:"127000",JPY:"12000000"};
const step=1000, path="/admin/valuation/shipping/preset";
let saved={unit:"sats",domesticCountry:"IT",zones:[{id:"domestic",name:"Italia",countries:["IT"],value:"25000"},...CONTINENT_GROUPS.map((g,i)=>({id:"ct-"+g.key,name:g.label,countries:g.countries,value:String(35000+i*5000)})),{id:"all",name:"Worldwide",countries:["ALL"],value:"65000"}],overrides:[]};
let revision=0,serial=0,backups=[];
const products=[{id:"demo1",title:"Demo 01"},{id:"demo2",title:"Demo 02"},{id:"demo3",title:"Demo 03"}];
const fail=(code="INVALID")=>{throw Object.assign(Error(code),{response:{data:{error:code}}})};
function sats(value,unit){if(decimal(value,unit==="sats"||unit==="JPY"?0:2,true)===0n)return 0;return unit==="sats"?manual(value):convert(value,rates[unit],unit,step)}
function snapshot(unit=saved.unit){
  if(unit!=="sats"&&!currencies.includes(unit))fail();
  const amount=v=>{const p=sats(v,saved.unit);return {priceSats:p,value:unit===saved.unit?String(v):unit==="sats"?String(p):p===0?"0":equivalent(p,rates[unit],unit)}};
  return {unit,savedUnit:saved.unit,step,latest:unit==="sats"?null:{source:"studio",rate:rates[unit],time:Date.now()},stale:false,token:String(revision),domesticCountry:saved.domesticCountry,products,
    rows:[...saved.zones.map(z=>({zoneId:z.id,productId:null,name:z.name,countries:z.countries,...amount(z.value)})),...saved.overrides.map(o=>{const z=saved.zones.find(z=>z.id===o.zoneId);return {zoneId:z.id,productId:o.productId,name:z.name,countries:z.countries,...amount(o.value)}})],
    backups:backups.map(b=>({id:b.id,created:b.created}))};
}
export default {
  async get(url){if(url.split("?")[0]!==path)fail();return {data:structuredClone(snapshot(new URLSearchParams(url.split("?")[1]).get("unit")||saved.unit))}},
  async put(url,body){
    if(url!==path||!body.confirm||body.token!==String(revision))fail("CONFLICT");
    if(body.unit!=="sats"&&!currencies.includes(body.unit))fail();
    const {unit,domesticCountry,zones,overrides}=body;
    if(new Set(zones.map(z=>z.id)).size!==zones.length)fail();
    for(const z of zones){if(!z.countries.length||z.countries.some(c=>!c))fail();sats(z.value,unit)}
    for(const o of overrides){if(!products.some(p=>p.id===o.productId)||!zones.some(z=>z.id===o.zoneId))fail();sats(o.value,unit)}
    backups.unshift({id:String(++serial),created:Date.now(),previous:structuredClone(saved)});
    saved=structuredClone({unit,domesticCountry,zones,overrides});revision++;return {data:structuredClone(snapshot())};
  },
  async post(url,body){if(url!==path+"/restore"||!body.confirm||body.token!==String(revision)||backups[0]?.id!==body.id)fail("CONFLICT");saved=backups.shift().previous;revision++;return {data:structuredClone(snapshot())}}
};
