// Private reference amounts. Only materialized integer sats enter the public catalogue.
import {createHash,randomUUID} from "node:crypto";
import {convert,decimal,equivalent,manual} from "../client/src/admin/valuationMath.js";
const hash = data=>createHash("sha256").update(JSON.stringify(data)).digest("hex");
const check = (ok,code="INVALID")=>{if(!ok)throw Error(code)};
const key = (productId,zoneId)=>JSON.stringify([productId,zoneId]);
const safe = fn=>{try{return fn()}catch{return null}};
const countries = z=>(Array.isArray(z.countries)?z.countries:String(z.countries||"").split(/[\s,]+/)).map(v=>String(v).trim().toUpperCase()).filter(Boolean);
const identity = z=>hash(countries(z).sort());
const sats = value=>decimal(value,0,true)===0n?0:manual(value);
export function shippingConvert(amount,rate,currency,step){
  return decimal(amount,currency==="JPY"?0:2,true)===0n?0:convert(amount,rate,currency,step);
}
export function shippingValuation(db,{clock,cfg,cache,fresh}){
  db.exec(`
    CREATE TABLE IF NOT EXISTS shipping_valuation_rules (
      key TEXT PRIMARY KEY, productId TEXT REFERENCES products(id) ON DELETE CASCADE, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS shipping_valuation_backups (
      id TEXT PRIMARY KEY, created INTEGER NOT NULL, data TEXT NOT NULL);
  `);
  const state=db.prepare("SELECT data FROM valuation_state WHERE name='shipping'");
  const enabled=()=>JSON.parse(state.get()?.data||"false")===true;
  const setEnabled=db.prepare("INSERT OR REPLACE INTO valuation_state(name,data) VALUES('shipping',?)");
  const rules=db.prepare("SELECT key,productId,data FROM shipping_valuation_rules WHERE json_extract(data,'$.mode')='dynamic'");
  const active=()=>rules.all().length;
  const readRule=db.prepare("SELECT data FROM shipping_valuation_rules WHERE key=?");
  const rule=k=>JSON.parse(readRule.get(k)?.data||"null");
  const put=db.prepare("INSERT OR REPLACE INTO shipping_valuation_rules(key,productId,data) VALUES(?,?,?)");
  const del=db.prepare("DELETE FROM shipping_valuation_rules WHERE key=?");
  const store=(r,data)=>data?put.run(r.key,r.productId,JSON.stringify(data)):del.run(r.key);
  const revision=()=>hash([cfg(),enabled()]);
  const rawSetting=(name,fallback)=>db.prepare("SELECT value FROM settings WHERE key=?").get(name)?.value??fallback;
  const setSetting=(name,value)=>db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(name,value);
  function zones(){
    const list=JSON.parse(rawSetting("shippingZones","[]"));
    check(Array.isArray(list));
    check(list.every(z=>z&&typeof z.id==="string"&&z.id&&countries(z).length&&safe(()=>sats(z.priceSats))!==null));
    check(new Set(list.map(z=>z.id)).size===list.length);
    return list;
  }
  function productRows(){
    return db.prepare("SELECT id,title,shippingZoneOverrides FROM products ORDER BY displayOrder,id").all();
  }
  function overrides(p){
    const list=JSON.parse(p.shippingZoneOverrides||"[]");
    check(Array.isArray(list)&&new Set(list.map(r=>r.id)).size===list.length);
    return list;
  }
  function rows(){
    const result=[],zs=zones(),zmap=new Map(zs.map(z=>[z.id,z]));
    function add(z,p,price){
      const k=key(p?.id??null,z.id),r=rule(k);
      const row={key:k,productId:p?.id??null,zoneId:z.id,title:p?.title||null,
        name:z.name||z.id,countries:countries(z),identity:identity(z),priceSats:sats(price)};
      if(r?.mode==="dynamic")check(r.identity===row.identity,"CONFLICT");
      result.push({...row,mode:r?.mode==="dynamic"?"dynamic":"fixed",amount:r?.mode==="dynamic"?r.amount:null,token:hash([row,r])});
    }
    for(const z of zs)add(z,null,z.priceSats);
    for(const p of productRows())for(const o of overrides(p)){
      const z=zmap.get(o.id);
      if(z)add(z,p,o.priceSats);
    }
    return result;
  }
  function snapshot(){
    const c=cfg(),q=cache().latest;
    return {enabled:enabled(),active:active(),currency:c.currency,step:c.step,revision:revision(),
      latest:q,stale:!fresh(q,c,clock()),warning:cache().warning,
      rows:rows().map(r=>({...r,current:q?safe(()=>r.priceSats===0?"0":equivalent(r.priceSats,q.rate,c.currency)):null})),
      backups:db.prepare("SELECT id,created,json_array_length(data) AS count FROM shipping_valuation_backups ORDER BY created DESC").all()};
  }
  const configure=db.transaction(({enabled:next,revision:rev})=>{
    check(typeof next==="boolean");
    check(rev===revision(),"CONFLICT");
    if(!next)check(active()===0,"ACTIVE");
    if(next)rows(); // reject ambiguous existing zone identities before enabling
    setEnabled.run(JSON.stringify(next));
  });
  function writePrice(r,price){
    if(r.productId!==null){
      const p=db.prepare("SELECT shippingZoneOverrides FROM products WHERE id=?").get(r.productId);
      check(p,"CONFLICT");
      const list=overrides(p),o=list.find(x=>x.id===r.zoneId);
      check(o,"CONFLICT");
      o.priceSats=price;
      db.prepare("UPDATE products SET shippingZoneOverrides=? WHERE id=?").run(JSON.stringify(list),r.productId);
    }else{
      const list=zones(),z=list.find(x=>x.id===r.zoneId);
      check(z&&identity(z)===r.identity,"CONFLICT");
      z.priceSats=price;
      setSetting("shippingZones",JSON.stringify(list));
      // Keep the legacy preset's mirrors in sync for the fixed-price editor.
      const domestic=rawSetting("shippingDomesticCountry","IT").toUpperCase();
      if(z.id==="domestic"||countries(z).length===1&&countries(z)[0]===domestic)
        setSetting("shippingDomesticPriceSats",String(price));
      const ct=/^ct-(EU|AS|NA|SA|OC|AF|ME)$/.exec(z.id);
      if(ct){
        const map=JSON.parse(rawSetting("shippingContinentPrices","{}"));
        map[ct[1]]=price;
        setSetting("shippingContinentPrices",JSON.stringify(map));
      }
      if(countries(z).length===1){
        const country=countries(z)[0];
        const list=JSON.parse(rawSetting("shippingOverrides","[]"));
        let changed=false;
        for(const entry of list)if(entry.country===country){entry.priceSats=price;changed=true}
        if(changed)setSetting("shippingOverrides",JSON.stringify(list));
      }
    }
  }
  function apply(row,r,q,c){
    const price=shippingConvert(r.amount,q.rate,c.currency,c.step);
    writePrice(row,price);
    store(row,{...r,identity:row.identity,applied:q,step:c.step,currency:c.currency});
  }
  const batch=db.transaction(({rows:requested,revision:rev,rate,confirm})=>{
    check(confirm===true&&Array.isArray(requested)&&requested.length>0&&requested.length<=500&&new Set(requested.map(r=>r.key)).size===requested.length);
    check(rev===revision(),"CONFLICT");
    const c=cfg(),q=cache().latest,all=new Map(rows().map(r=>[r.key,r])),id=randomUUID(),backup=[];
    for(const input of requested){
      const row=all.get(input.key);
      check(row&&row.token===input.token,"CONFLICT");
      check(["fixed","dynamic"].includes(input.mode));
      let next={mode:"fixed",identity:row.identity,version:id};
      if(input.mode==="dynamic"){
        check(enabled()&&fresh(q,c,clock()),"STALE");
        check(rate===q.rate,"CONFLICT");
        check(shippingConvert(input.amount,q.rate,c.currency,c.step)===input.priceSats,"CONFLICT");
        next={...next,mode:"dynamic",amount:String(input.amount)};
      }else check(input.priceSats===row.priceSats,"CONFLICT");
      backup.push({row,prior:rule(row.key),next});
    }
    db.prepare("INSERT INTO shipping_valuation_backups VALUES(?,?,?)").run(id,clock(),JSON.stringify(backup));
    for(const b of backup){
      if(b.next.mode==="dynamic")apply(b.row,b.next,q,c);
      else store(b.row,b.next);
    }
    return id;
  });
  const restore=db.transaction(({id,confirm})=>{
    const b=db.prepare("SELECT data FROM shipping_valuation_backups WHERE id=?").get(id);
    check(confirm===true&&b);
    const all=new Map(rows().map(r=>[r.key,r])),entries=JSON.parse(b.data),c=cfg(),q=cache().latest;
    for(const e of entries){
      const r=all.get(e.row.key),current=rule(e.row.key);
      check(r&&r.identity===e.row.identity&&current?.version===id,"CONFLICT");
      if(current.mode==="fixed")check(r.priceSats===e.row.priceSats,"CONFLICT");
      if(e.prior?.mode==="dynamic")check(enabled()&&e.prior.currency===c.currency&&fresh(q,c,clock()),"STALE");
    }
    for(const e of entries){
      if(e.prior?.mode==="dynamic")apply(e.row,e.prior,q,c);
      else {writePrice(e.row,e.row.priceSats);store(e.row,e.prior);}
    }
    db.prepare("DELETE FROM shipping_valuation_backups WHERE id=?").run(id);
  });
  function reprice(q,c){
    if(!active())return;
    check(enabled(),"CONFLICT");
    const all=new Map(rows().map(r=>[r.key,r]));
    for(const item of rules.all()){
      const r=JSON.parse(item.data),row=all.get(item.key);
      check(row&&r.identity===row.identity&&r.currency===c.currency,"CONFLICT");
      if(r.applied?.rate!==q.rate||r.step!==c.step||r.applied?.time!==q.time)apply(row,r,q,c);
    }
  }
  function guardSettings(input){
    if(active()&&Object.values(input).some(v=>v!==undefined))throw Error("ACTIVE");
  }
  function guardProduct(id,list){
    if(list===undefined||!active())return;
    const current=db.prepare("SELECT shippingZoneOverrides FROM products WHERE id=?").get(id);
    if(!current)return;
    const before=overrides(current);
    for(const r of rules.all().filter(r=>r.productId===id)){
      const [,zoneId]=JSON.parse(r.key);
      const old=before.find(o=>o.id===zoneId),next=list.find(o=>o.id===zoneId);
      check(old&&next&&old.priceSats===next.priceSats,"ACTIVE");
    }
  }
  function guard(zone,items){
    if(!zone)return false;
    let indexed=false;
    const c=cfg(),q=cache().latest;
    for(const item of items){
      const override=item.shippingZoneOverrides?.find(o=>o.id===zone.id);
      const r=rule(key(override?item.productId:null,zone.id));
      if(r?.mode!=="dynamic")continue;
      indexed=true;
      check(enabled()&&r.identity===identity(zone)&&r.currency===c.currency,"PRICE_UNAVAILABLE");
      const actual=override?override.priceSats:zone.priceSats;
      if(decimal(r.amount,c.currency==="JPY"?0:2,true)===0n)check(actual===0,"PRICE_UNAVAILABLE");
      else check(fresh(q,c,clock())&&shippingConvert(r.amount,q.rate,c.currency,c.step)===actual,"PRICE_UNAVAILABLE");
    }
    return indexed;
  }
  return {enabled,active,snapshot,configure:configure.immediate,batch:batch.immediate,restore:restore.immediate,reprice,guardSettings,guardProduct,guard};
}
