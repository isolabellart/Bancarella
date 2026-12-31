// Synchronous, read-only accounting checks. Schema creation is a separate operation.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {existsSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
const check=(ok,code)=>{if(!ok)throw Error(code)};
const ref=x=>typeof x==='string'&&x.trim()===x&&x.length>0;
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const paid=new Set(['PAID','PREPARATION','SHIPPED']);
const closed=new Set(['CANCELED','CANCELLED','EXPIRED','FAILED']);
const sha=b=>createHash('sha256').update(b).digest('hex');
export const recoveryDDL='CREATE TABLE IF NOT EXISTS recovery_state(id INTEGER PRIMARY KEY CHECK(id=1),hold INTEGER NOT NULL DEFAULT 0, lastBackup TEXT, reminder INTEGER DEFAULT 7)';
export const slotsDDL='CREATE TABLE IF NOT EXISTS release_slots(id TEXT PRIMARY KEY,highest INTEGER NOT NULL,active TEXT,previous TEXT,trial INTEGER DEFAULT 0)';
export function initializeRecovery(db){
  db.exec(recoveryDDL+'; INSERT OR IGNORE INTO recovery_state(id) VALUES(1)');
}
export function initializeSlots(db){db.exec(slotsDDL)}
const canonical=s=>s.replace(/IF NOT EXISTS /i,'').replace(/\s/g,'').toLowerCase();
export function technicalBarrier(db){
  for(const [name,ddl] of [['recovery_state',recoveryDDL],['release_slots',slotsDDL]]){
    const table=db.prepare('SELECT sql FROM main.sqlite_schema WHERE type=? AND name=?').get('table',name);
    check(table&&canonical(table.sql)===canonical(ddl),'SCHEMA_REQUIRED_'+name);
  }
  check(db.prepare('SELECT hold FROM recovery_state WHERE id=1').get()?.hold===0,'RECOVERY_HOLD');
  check(!db.prepare('SELECT 1 FROM release_slots WHERE trial IS NOT 0 OR highest<0 OR typeof(highest)<>\'integer\' OR id IS NULL').get(),'WEB_TRIAL');
}
// Only a signed, shop-specific final disposition can close a historical BTC exception.
// The key set is provisioned inside the signed slot. Never trust a key supplied by the report.
export function orderDigest(row){
  return sha(JSON.stringify(Object.keys(row).sort().map(k=>[k,row[k]])));
}
function verifiedClosures(context){
  check(context?.slot&&context?.root,'CLOSURE_REQUIRED');
  const read=path=>{
    check(statSync(path).size<=4194304,'CLOSURE_SIZE');
    return JSON.parse(readFileSync(path,'utf8'));
  };
  const policy=read(join(context.slot,'server','reconciliation-keys.json'));
  const {signed,signatures}=read(join(context.root,'closed.json'));
  check(ref(policy.shop)&&Array.isArray(policy.keys)&&policy.keys.length===2&&
    typeof signed==='string'&&Array.isArray(signatures)&&signatures.length===2,'CLOSURE_FORMAT');
  const signers=new Set();
  for(const pem of policy.keys){
    const key=createPublicKey(pem);
    check(key.asymmetricKeyType==='ed25519'&&signatures.some(s=>typeof s==='string'&&s.length===88&&
      verify(null,Buffer.from(signed),key,Buffer.from(s,'base64'))),'CLOSURE_SIGNATURE');
    signers.add(key.export({type:'spki',format:'der'}).toString('hex'));
  }
  const m=JSON.parse(signed),now=Date.now();
  check(signers.size===2&&m.domain==='bancarella.closed.v1'&&m.shop===policy.shop&&
    integer(m.issued)&&integer(m.expires)&&m.issued<=now&&now<m.expires&&m.expires-m.issued<=86400000&&
    Array.isArray(m.entries),'CLOSURE_SCOPE');
  const result=new Map();
  for(const e of m.entries){
    check(/^[a-f0-9]{64}$/.test(e.digest)&&/^[a-f0-9]{64}$/.test(e.evidence)&&!result.has(e.digest)&&
      e.received===0&&e.final===true&&ref(e.account)&&ref(e.provider),'CLOSURE_EVIDENCE');
    result.set(e.digest,e.disposition);
  }
  return result;
}
// Migrated, already shipped BTC orders only. No accounting replay or invented timestamps.
// The shop-specific trust anchor and manifest digest live in both signed release slots.
export const historyDDL='CREATE TABLE historical_settlements(id INTEGER PRIMARY KEY CHECK(id=1), signed TEXT NOT NULL, signatures TEXT NOT NULL)';
export function settlementDigest(o){
  const fields=['id','createdAt','items','status','subtotalSats','shippingSats','totalSats','paymentMethod',
    'paymentHash','paymentRequest','lnurlVerifyUrl','onchainId','onchainTxid','onchainProvider','onchainAddress',
    'onchainStatus','onchainAmountSats','onchainConfirmedSats','onchainMempoolSats','xpubIndex'];
  return sha(JSON.stringify(fields.map(k=>[k,o[k]])));
}
function historical(db,context){
  const policyFile=context.slot&&join(context.slot,'server','settlement-keys.json');
  const present=db.prepare("SELECT sql FROM main.sqlite_schema WHERE name='historical_settlements' AND type='table'").get();
  const configured=policyFile&&existsSync(policyFile);
  if(!present&&!configured)return new Map();
  check(present&&canonical(present.sql)===canonical(historyDDL)&&configured,'HISTORY_POLICY');
  check(statSync(policyFile).size<16384,'HISTORY_POLICY');
  const p=JSON.parse(readFileSync(policyFile,'utf8'));
  const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
  check(hash(p.shop)&&hash(p.manifest)&&p.keys?.length===2&&Array.isArray(p.keys),'HISTORY_POLICY');
  const row=db.prepare('SELECT signed,signatures FROM main.historical_settlements WHERE id=1 AND length(CAST(signed AS BLOB)) BETWEEN 1 AND 4194304 AND length(signatures)<1024').get();
  check(row&&typeof row.signed==='string'&&sha(row.signed)===p.manifest,'HISTORY_MANIFEST');
  const signatures=JSON.parse(row.signatures);
  check(Array.isArray(signatures)&&signatures.length===2,'HISTORY_SIGNATURE');
  const seen=new Set();
  for(const pem of p.keys){
    const key=createPublicKey(pem);
    check(key.asymmetricKeyType==='ed25519'&&signatures.some(s=>typeof s==='string'&&s.length===88&&verify(null,Buffer.from(row.signed),key,Buffer.from(s,'base64'))),'HISTORY_SIGNATURE');
    seen.add(key.export({type:'spki',format:'der'}).toString('hex'));
  }
  check(seen.size===2,'HISTORY_SIGNATURE');
  const doc=JSON.parse(row.signed);
  check(doc.domain==='bancarella.settled.v1'&&doc.shop===p.shop&&hash(doc.source)&&
    Array.isArray(doc.entries)&&doc.entries.length>0&&doc.entries.length===p.count,'HISTORY_SCOPE');
  const result=new Map(),proofs=new Set();
  for(const e of doc.entries){
    check(hash(e.digest)&&hash(e.evidence)&&!proofs.has(e.evidence)&&!result.has(e.digest)&&
      e.settled===true&&integer(e.amount)&&e.amount>0&&['lightning','onchain'].includes(e.rail),'HISTORY_EVIDENCE');
    proofs.add(e.evidence);result.set(e.digest,e);
  }
  return result;
}
// Legacy on-chain checkout stored its BIP21 URI in paymentRequest as well.
export function legacyOnchainRequest(o){
  if(!o.paymentRequest)return true;
  const p=o.paymentRequest;
  if(!ref(p)||p!==o.onchainBip21||!ref(o.onchainAddress)||!p.startsWith('bitcoin:'))return false;
  const [address,query,...extra]=p.slice(8).split('?');
  if(address!==o.onchainAddress||extra.length||p.includes('#'))return false;
  const params=new URLSearchParams(query);
  const seen=new Set();
  for(const [k,v] of params){
    if(seen.has(k)||!['amount','label','message'].includes(k))return false;
    seen.add(k);
    if(k==='amount'){
      if(!/^\d+(?:\.\d{1,8})?$/.test(v))return false;
      const [whole,fraction='']=v.split('.');
      if(!integer(o.totalSats)||BigInt(whole)*100000000n+BigInt(fraction.padEnd(8,'0'))!==BigInt(o.totalSats))return false;
    }
  }
  return true;
}
function noChain(o){
  return ['onchainProvider','onchainId','onchainSwapId','onchainAddress','onchainTxid','onchainStatus',
    'onchainBip21','onchainExpiresAt','boltzSwapId','boltzAddress','boltzStatus'].every(k=>o[k]==null||o[k]==='')&&
    ['onchainAmountSats','onchainMempoolSats','onchainConfirmedSats','boltzExpectedAmountSats'].every(k=>o[k]==null||o[k]===0)&&o.xpubIndex==null;
}
export function financialBarrier(db,edition,context={}){
  technicalBarrier(db);
  const one=sql=>db.prepare(sql).get();
  check(one('SELECT edition FROM shop_edition WHERE id=1')?.edition===edition,'EDITION_MISMATCH');
  check(!one('SELECT 1 FROM payment_receipts r LEFT JOIN orders o ON r.orderId=o.id WHERE o.id IS NULL')&&
    !one('SELECT 1 FROM payment_receipts GROUP BY orderId HAVING count(*)>1')&&
    !one('SELECT 1 FROM orders GROUP BY id HAVING count(*)>1'),'ORPHAN_OR_DUPLICATE');
  const receipt=db.prepare('SELECT * FROM payment_receipts WHERE orderId=?');
  const references=new Map(),other=new Map();
  function claim(value,id){
    check(ref(value),'MISSING_REFERENCE');
    const k=value.toLowerCase();
    check(!references.has(k)||references.get(k)===id,'AMBIGUOUS_REFERENCE');
    references.set(k,id);
  }
  const history=historical(db,context);
  let closures;
  for(const o of db.prepare('SELECT * FROM orders').iterate()){
    const r=receipt.get(o.id),settled=paid.has(o.status);
    check(ref(o.id)&&integer(o.totalSats)&&(settled||closed.has(o.status)),'PAYMENT_REVIEW');
    const key=history.size?settlementDigest(o):null;
    const past=history.get(key);
    if(past){
      check(!r&&o.status==='SHIPPED'&&past.rail===o.paymentMethod&&past.amount===o.totalSats,'HISTORY_CONFLICT');
      const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/i.test(x);
      check(past.rail==='lightning'?hex(o.paymentHash)&&ref(o.paymentRequest)&&ref(o.lnurlVerifyUrl):
        hex(o.onchainTxid)&&integer(o.xpubIndex)&&o.onchainProvider==='xpub'&&!o.paymentHash&&legacyOnchainRequest(o),'HISTORY_REFERENCE');
      history.delete(key);
    }else if(settled){
      check(r?.allocation==='allocated'&&r.amountSats===o.totalSats&&integer(r.receivedAt)&&r.receivedAt>0&&
        ['PENDING','EXPIRED','FAILED'].includes(r.previousStatus),'RECEIPT_MISMATCH');
    }else check(!r,'TERMINAL_WITH_RECEIPT');
    if(o.subtotalSats!==undefined||o.shippingSats!==undefined)
      check(integer(o.subtotalSats)&&integer(o.shippingSats)&&o.subtotalSats+o.shippingSats===o.totalSats,'TOTAL_MISMATCH');
    if(o.paymentHash!=null&&o.paymentHash!=='')claim(o.paymentHash,o.id);
    if(!['lightning','onchain'].includes(o.paymentMethod)){
      check(edition!=='Bancarella'&&typeof context.audit==='function'&&noChain(o)&&!o.paymentHash&&!o.paymentRequest,'UNKNOWN_METHOD');
      other.set(o.id,{o,settled});continue;
    }
    check(o.totalSats>0,'INVALID_SATS');
    if(o.paymentMethod==='onchain'){
      if(!settled&&noChain(o)&&!o.paymentHash&&!o.paymentRequest&&!o.lnurlVerifyUrl&&!o.lnurlExpiresAt){
        closures??=verifiedClosures(context);
        const key=orderDigest(o);
        check(closures.get(key)==='never-issued','UNRESOLVED_HISTORY');
        closures.delete(key);continue;
      }
      check(settled&&ref(o.onchainId)&&ref(o.onchainAddress)&&['xpub','btcpay'].includes(o.onchainProvider)&&
        o.onchainAmountSats===o.totalSats&&o.onchainConfirmedSats===o.totalSats&&o.onchainMempoolSats===0&&
        ['CONFIRMED','PAID'].includes(o.onchainStatus),'CHAIN_REVIEW');
      claim(o.onchainId,o.id);claim(o.onchainAddress,o.id);
      if(o.onchainSwapId)claim(o.onchainSwapId,o.id);
      if(o.onchainTxid)claim(o.onchainTxid,o.id);
    }else{
      check(noChain(o),'MIXED_RAILS');
      if(settled)check(ref(o.paymentHash),'MISSING_REFERENCE');
      else{
        closures??=verifiedClosures(context);
        const key=orderDigest(o),verdict=closures.get(key);
        check(ref(o.paymentHash)?verdict==='invoice-final-unpaid':
          (!o.paymentRequest&&!o.lnurlVerifyUrl&&!o.lnurlExpiresAt&&verdict==='never-issued'),'UNRESOLVED_HISTORY');
        closures.delete(key);
      }
    }
  }
  check(!history.size,'HISTORY_INCOMPLETE');
  check(!closures?.size,'STALE_CLOSURE');
  if(context.audit)check(context.audit(db,other,context.preparing===true)===true,'PRIVATE_REVIEW');
  else for(const {name} of db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND substr(name,1,5)='plus_'").all()){
    check(/^plus_[a-z_]+$/.test(name)&&!one('SELECT 1 FROM "'+name+'" LIMIT 1'),'PRIVATE_HISTORY');
  }
  check(!one("SELECT 1 FROM order_status_emails WHERE state='sending'")&&
    !one('SELECT 1 FROM order_delivery WHERE lease IS NOT NULL'),'DELIVERY_REVIEW');
  check(!one('SELECT 1 FROM digital_purchases WHERE granted IS NULL'),'RIGHTS_REVIEW');
}
