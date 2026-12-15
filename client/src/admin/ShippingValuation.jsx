import React,{useEffect,useState} from "react";
import api from "../services/api.js";
import {useAdminI18n} from "./i18n.jsx";
import {convert,decimal} from "./valuationMath.js";
import "./valuation.css";
const path="/admin/valuation/shipping";
const safe=fn=>{try{return fn()}catch{return null}};
const price=(amount,q,c,step)=>decimal(amount,c==="JPY"?0:2,true)===0n?0:convert(amount,q.rate,c,step);
export default function ShippingValuation({dirty,onSaved}){
  const {t,lang}=useAdminI18n();
  const [state,setState]=useState(null),[draft,setDraft]=useState({}),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const format=n=>Number(n).toLocaleString(lang==="it"?"it-IT":"en-GB");
  async function run(action,body){
    setBusy(true);setMessage("");
    try{
      const {data}=await (action==="load"?api.get(path):action==="toggle"?api.put(path,body):api.post(path+"/"+action,body));
      setState(data);setDraft({});
      if(action!=="load"){await onSaved?.();setMessage(t("Tariffe salvate.","Shipping rates saved."));}
    }catch(e){
      const code=e.response?.data?.error;
      setMessage(code==="ACTIVE"?t("Prima fissa tutte le tariffe automatiche in sats.","Freeze all automatic rates in sats first."):
        code==="CONFLICT"?t("Tariffe cambiate. Ricarica prima di confermare.","Rates changed. Reload before confirming."):
        t("Verifica le zone, i valori e la quotazione. Nessuna modifica automatica alla configurazione esistente.","Check zones, amounts and rate. Existing configuration is not changed automatically."));
    }finally{setBusy(false)}
  }
  useEffect(()=>{run("load")},[]);
  const disabled=busy||dirty;
  if(!state)return <div className="vp vp-panel"><p role="status">{message||t("Caricamento tariffe automatiche…","Loading automatic rates…")}</p><button type="button" onClick={()=>run("load")}>{t("Ricarica","Reload")}</button></div>;
  const rows=state.rows.map(r=>{
    const d=draft[r.key]||{},mode=d.mode??r.mode,amount=d.amount??r.amount??r.current??"";
    const next=mode==="fixed"?r.priceSats:state.stale?null:safe(()=>price(amount,state.latest,state.currency,state.step));
    return {...r,mode,amount,next,edited:Object.hasOwn(draft,r.key)};
  });
  const chosen=rows.filter(r=>r.edited);
  const edit=(key,patch)=>setDraft(d=>({...d,[key]:{...d[key],...patch}}));
  const selectAll=(mode,list)=>setDraft(d=>({...d,...Object.fromEntries(list.filter(r=>mode==="dynamic"||r.mode==="dynamic").map(r=>[r.key,{...d[r.key],mode}]))}));
  const valid=chosen.length>0&&chosen.length<=500&&chosen.every(r=>Number.isSafeInteger(r.next)&&r.next>=0);
  const renderRow=r=><div key={r.key} className="vp-row">
    <div><b>{r.title?r.title+" · ":""}{r.name}</b><p>{format(r.priceSats)} sats · {r.countries.slice(0,6).join(", ")}{r.countries.length>6?"…":""}</p></div>
    <label>{t("Modalità","Mode")}<select value={r.mode} onChange={e=>edit(r.key,{mode:e.target.value})}><option value="fixed">{t("Fisso in sats","Fixed sats")}</option><option value="dynamic">{t("Automatico","Automatic")}</option></select></label>
    {r.mode==="dynamic"&&<label>{t("Costo","Cost")} · {state.currency}<input inputMode="decimal" value={r.amount} onChange={e=>edit(r.key,{amount:e.target.value})}/></label>}
    <div><span>{t("Nuova tariffa","New rate")}</span><strong>{r.next===null?"—":format(r.next)+" sats"}</strong></div>
  </div>;
  return <section className="vp vp-panel">
    <h2>{t("Tariffe di spedizione automatiche","Automatic shipping rates")}</h2>
    <p>{t("Inserisci i costi del corriere nella tua valuta. Il negozio mostra e accetta solo sats. Le tariffe gratuite restano a zero.","Enter carrier costs in your currency. The shop displays and accepts only sats. Free shipping stays at zero.")}</p>
    <fieldset disabled={disabled}>
      <label className="vp-check"><input type="checkbox" checked={state.enabled} onChange={e=>run("toggle",{enabled:e.target.checked,revision:state.revision})}/>{t("Abilita conversione spedizioni","Enable shipping conversion")}</label>
      <p>{state.currency} · {state.latest?"1 BTC = "+format(state.latest.rate)+" "+state.currency+" · "+new Date(state.latest.time).toLocaleString(lang):t("Quotazione non disponibile","Quote unavailable")}</p>
      {state.stale&&state.enabled&&<p role="alert">{t("Quotazione non disponibile o scaduta. Ricarica prima di convertire.","Missing or stale quote. Reload before converting.")}</p>}
      <p>{state.active} {t("tariffe automatiche","automatic rates")} · <a href="/admin/dashboard/valuation">{t("Valuta e fonte in Valutazione e prezzi","Currency and feed in Valuation & Pricing")}</a></p>
      {state.enabled&&<>
        {!rows.length&&<p>{t("Salva prima le zone nel preset sottostante.","Save your zones in the preset below first.")}</p>}
        <div className="vp-actions">
          <button type="button" disabled={state.stale||!rows.length} onClick={()=>selectAll("dynamic",rows.slice(0,500))}>{t("Converti tutte le tariffe (max 500)","Convert all rates (max 500)")}</button>
          <button type="button" disabled={!state.active} onClick={()=>selectAll("fixed",rows.filter(r=>r.mode==="dynamic").slice(0,500))}>{t("Fissa le tariffe correnti in sats","Freeze current rates in sats")}</button>
          <button type="button" onClick={()=>run("load")}>{t("Ricarica","Reload")}</button>
        </div>
        {rows.filter(r=>!r.productId).map(renderRow)}
        {rows.some(r=>r.productId)&&<details><summary>{t("Tariffe specifiche per prodotto","Product-specific rates")}</summary>{rows.filter(r=>r.productId).map(renderRow)}</details>}
        {chosen.length>500&&<p role="alert">{t("Massimo 500 tariffe per conferma.","Up to 500 rates per confirmation.")}</p>}
        <button type="button" className="vp-save" disabled={!valid} onClick={()=>{
          if(window.confirm(t("Salvare il backup e applicare le tariffe selezionate?","Back up and apply the selected rates?")))run("convert",{confirm:true,revision:state.revision,rate:state.latest?.rate,rows:chosen.map(r=>({key:r.key,token:r.token,mode:r.mode,amount:r.amount,priceSats:r.next}))});
        }}>{t("Conferma tariffe","Confirm rates")} · {chosen.length}</button>
      </>}
      {state.backups.length>0&&<details><summary>{t("Ripristina tariffe precedenti","Restore previous rates")}</summary>{state.backups.map(b=><button type="button" key={b.id} onClick={()=>{if(window.confirm(t("Ripristinare le tariffe?","Restore rates?")))run("restore",{id:b.id,confirm:true})}}>{new Date(b.created).toLocaleString(lang)} · {b.count} ↶</button>)}</details>}
    </fieldset>
    {dirty&&<p>{t("Salva prima le modifiche delle preferenze.","Save preference changes first.")}</p>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
