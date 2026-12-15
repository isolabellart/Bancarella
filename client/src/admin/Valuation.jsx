import React, {useEffect, useState} from "react";
import {Link} from "react-router-dom";
import api from "../services/api.js";
import {useAdminI18n} from "./i18n.jsx";
import {currencies, steps, convert, suggestion, gallery, manual, decimal} from "./valuationMath.js";
import "./valuation.css";

const safe = fn => { try { return fn(); } catch { return null; } };
const date = (time,lang) => new Date(time).toLocaleString(lang === "it" ? "it-IT" : "en-GB");
const fmt = (n,lang) => Number(n).toLocaleString(lang === "it" ? "it-IT" : "en-GB",{maximumFractionDigits:8});
const path = "/admin/valuation";
function Field({label,value,onChange,integer=false,...rest}) {
  return <label>{label}
    <input inputMode={integer ? "numeric":"decimal"} value={value} onChange={e=>onChange(e.target.value)} {...rest}/>
  </label>;
}
function Mode({value,onChange,fixed=true,label}) {
  const {t} = useAdminI18n();
  return <label>{label}
    <select value={value} onChange={e=>onChange(e.target.value)}>
      {fixed && <option value="fixed">{t("Fisso in sats","Fixed sats")}</option>}
      <option value="dynamic">{t("Dinamico","Dynamic")}</option>
      <option value="hybrid">{t("Ibrido · sats con minimo garantito","Hybrid · sats with a floor")}</option>
    </select>
  </label>;
}
function Quote({state,q=state.latest}) {
  const {t,lang} = useAdminI18n();
  return <div className="vp-quote">
    {q && <><b>1 BTC = {fmt(q.rate,lang)} {state.config.currency}</b>
      <span>{date(q.time,lang)} · {({studio:t("Simulazione","Simulation"),self:"Mempool · self-hosted",kraken:"Kraken",mempool:"Mempool.space"})[q.source]}</span></>}
    {state.stale ? <p role="alert">{t("Quotazione assente o scaduta. Acquisto sospeso per i prodotti a prezzo automatico.","Missing or stale rate. Purchases at automatic prices paused.")}</p>
      : state.warning && <p role="status">{state.warning==="FALLBACK" ? t("Fonte di riserva attiva","Backup feed active") :
        t("Fonte non disponibile. Ultima quotazione valida conservata.","Feed unavailable. Last valid quote retained.")}</p>}
  </div>;
}

export function useValuation(initial,width,height,fixed,available=true) {
  const [state,setState] = useState(initial.valuation);
  const [draft,update] = useState({});
  useEffect(()=>{
    if (initial.id || initial.valuation) return;
    let active = true;
    api.get(path).then(r=>{ if (active) setState(r.data); }).catch(()=>{});
    return ()=>{ active=false; };
  },[initial]);
  const c = state?.config, r = state?.rule;
  if (!c || (!c.enabled && !c.artist)) return {price:fixed};
  const mode = draft.mode ?? r?.mode ?? (!initial.id && c.enabled && available ? c.mode : "fixed");
  const override = draft.override ?? r?.override ?? "";
  const suggested = c.artist ? safe(()=>suggestion(width,height,override || c.coefficient,c.currency)) : null;
  const amount = draft.amount ?? r?.amount ?? suggested ?? "";
  const base = draft.base ?? r?.base ?? (fixed || "");
  const same = mode !== "fixed" && r?.mode === mode && r.amount === amount &&
    (mode !== "hybrid" || String(base) === String(r.base)) && !draft.reprice;
  const q = same ? r.applied : state.latest;
  const computed = safe(()=>convert(amount,q.rate,c.currency,c.step));
  const price = mode === "fixed" ? fixed : same ? initial.priceSats :
    state.stale || !computed ? null : mode === "hybrid" ? safe(()=>Math.max(manual(base),computed)) : computed;
  const payload = {mode,override,amount,base,rate:q?.rate,revision:state.revision,token:state.token,reprice:!!draft.reprice};
  return {state,price,payload,suggested,same,q,computed,invalid:(!available && !same && mode!=="fixed") || (!!override && !safe(()=>decimal(override))),
    change:values=>update(prev=>({...prev,...values}))};
}

export function ProductValuation({model,setFixed,available=true}) {
  const {t,lang} = useAdminI18n();
  if (!model.payload) return null;
  const {state,payload,price,change,suggested,q,computed,same} = model;
  const {mode,amount,base,override} = payload;
  const c = state.config;
  return <details className="vp vp-panel" open={mode !== "fixed" || undefined}>
    <summary>{t("Valutazione e prezzi","Valuation & Pricing")}</summary>
    {!available && <p role="status">{t("La conversione è riservata ai prodotti visibili e disponibili per la vendita.","Only visible products available for sale can be converted.")}</p>}
    <div className="vp-grid">
      {c.enabled && (available || mode!=="fixed") && <Mode label={t("Prezzo di quest’opera","Pricing for this work")} value={mode}
        onChange={mode=>{if (mode==="fixed" && price) setFixed(price); change({mode});}}/>}
      {mode==="hybrid" && <Field label={t("Prezzo base in sats","Base price in sats")} integer value={base} onChange={base=>change({base})}/>}
      {c.artist && <>
        <Field label={t("Coefficiente personale","Individual coefficient")} value={override} placeholder={t("Ereditato","Inherited")+" · "+c.coefficient} onChange={override=>change({override})}/>
        <div><span>{t("Valore suggerito","Suggested value")} · {c.coefficient} {t("globale","global")}</span>
          <strong>{suggested ? fmt(suggested,lang)+" "+c.currency : t("Verifica misure e coefficiente","Check dimensions and coefficient")}</strong></div>
      </>}
      {mode !== "fixed" && <Field label={(mode==="hybrid" ? t("Minimo","Floor") : t("Valore effettivo","Approved value"))+" · "+c.currency}
        value={amount} onChange={amount=>change({amount})}/>}
      {c.artist && mode !== "fixed" && <button type="button" disabled={!suggested} onClick={()=>change({amount:suggested,reprice:true})}>
        {t("Ripristina il suggerimento","Restore suggestion")}</button>}
    </div>
    <Quote state={state} q={q}/>
    {same && <p>{t("Prezzo aggiornato","Price updated")} · {date(state.rule.updated,lang)}</p>}
    {mode === "fixed" && suggested && <button type="button" disabled={state.stale || !safe(()=>convert(suggested,q.rate,c.currency,c.step))}
      onClick={()=>setFixed(convert(suggested,q.rate,c.currency,c.step))}>
      {t("Fissa il suggerimento in sats","Use suggestion as fixed sats")} · {safe(()=>fmt(convert(suggested,q.rate,c.currency,c.step),lang))}</button>}
    {mode !== "fixed" && <div className="vp-result" aria-live="polite">
      {mode==="hybrid" && computed && <span>{t("Minimo equivalente","Equivalent floor")} · {fmt(same ? convert(amount,q.rate,c.currency,state.rule.step) : computed,lang)} sats</span>}
      <strong>{price ? fmt(price,lang)+" sats" : t("Verifica valore e quotazione","Check amount and rate")}</strong>
      {same && !state.stale && state.latest?.rate !== q.rate && <button type="button" onClick={()=>change({reprice:true})}>
        {t("Usa l’ultima quotazione","Use latest rate")}</button>}
    </div>}
  </details>;
}

export function Simulator({currency}) {
  const {t,lang} = useAdminI18n();
  const [net,setNet] = useState("540"), [commission,setCommission] = useState("35"), [vat,setVat] = useState("22");
  const result = safe(()=>gallery(net,commission,vat,currency));
  return <details className="vp-panel">
    <summary>{t("Simulatore commissioni gallerie","Gallery commission simulator")}</summary>
    <p>{t("Calcolo privato. Il prezzo in negozio resta invariato.","Private estimate. Store prices stay unchanged.")}</p>
    <div className="vp-grid">
      <Field label={t("Ricavo netto","Net proceeds")+" · "+currency} value={net} onChange={setNet}/>
      <Field label={t("Commissione","Commission")+" %"} value={commission} onChange={setCommission}/>
      <Field label={t("IVA sulla commissione","VAT on commission")+" %"} value={vat} onChange={setVat}/>
    </div>
    <div className="vp-result" aria-live="polite">{result ? <>
      <span>{t("Commissione effettiva","Effective fee")} · {fmt(result.fee,lang)}%</span>
      <strong>{t("Prezzo minimo","Minimum price")} · {fmt(result.gross,lang)} {currency}</strong>
    </> : t("Verifica importo e percentuali. Il costo effettivo deve essere inferiore al 100%.","Check the amount and percentages. Effective cost must be below 100%.")}</div>
  </details>;
}

function Conversion({state,run}) {
  const {t,lang} = useAdminI18n();
  const [selected,setSelected] = useState([]), [values,setValues] = useState({});
  const [mode,setMode] = useState(state.config.mode === "hybrid" ? "hybrid":"dynamic");
  const {rows,config:c,latest:q} = state;
  const plan = rows.map(r=>{
    const amount = values[r.id] ?? r.current ?? "";
    const converted = safe(()=>convert(amount,q.rate,c.currency,c.step));
    const priceSats = converted && (mode === "hybrid" ? Math.max(converted,r.priceSats) : converted);
    return {...r,amount,priceSats,old:r.priceSats};
  });
  const chosen = plan.filter(r=>selected.includes(r.id));
  const valid = !state.stale && chosen.length>0 && chosen.length <= 500 && chosen.every(r=>r.priceSats);
  return <details className="vp-panel">
    <summary>{t("Converti prezzi fissi","Convert fixed prices")} · {rows.length}</summary>
    <p>{t("Solo prodotti disponibili. Il valore iniziale è il controvalore attuale, arrotondato per eccesso. Verifica ogni riga prima di confermare.","Available products only. Each amount starts at the current equivalent, rounded up. Review each row before confirming.")}</p>
    <div className="vp-grid">
      <Mode fixed={false} value={mode} onChange={setMode} label={t("Nuova modalità","New mode")}/>
      <button type="button" onClick={()=>setSelected(selected.length ? [] : rows.slice(0,500).map(r=>r.id))}>
        {selected.length ? t("Deseleziona","Deselect all") : t("Seleziona tutti (max 500)","Select all (up to 500)")}</button>
      {c.artist && <button type="button" onClick={()=>setValues({...values,...Object.fromEntries(chosen.filter(r=>r.suggested).map(r=>[r.id,r.suggested]))})}>
        {t("Applica suggerimenti alla selezione","Use suggestions for selection")}</button>}
    </div>
    {plan.map(r=><div key={r.id} className="vp-row">
      <label className="vp-check"><input type="checkbox" checked={selected.includes(r.id)} onChange={e=>setSelected(e.target.checked ?
        [...selected,r.id] : selected.filter(id=>id!==r.id))}/>{r.title}</label>
      <div>{fmt(r.old,lang)} sats · {r.current ? fmt(r.current,lang) : "—"} {c.currency}
        {c.artist && <p>{t("Suggerito","Suggested")} · {r.suggested ? fmt(r.suggested,lang) : "—"}</p>}</div>
      <Field label={t("Valore","Value")+" · "+c.currency} value={r.amount} onChange={v=>setValues({...values,[r.id]:v})}/>
      <b>{r.priceSats ? fmt(r.priceSats,lang)+" sats ("+((r.priceSats-r.old)*100/r.old).toFixed(2)+"%)" : "—"}</b>
    </div>)}
    <button className="vp-save" type="button" disabled={!valid} onClick={()=>{
      if (window.confirm(t("Salvare il backup e convertire i prodotti selezionati?","Back up and convert selected products?")))
        run("convert",{mode,revision:state.revision,rate:q.rate,confirm:true,rows:chosen.map(({id,token,amount,priceSats})=>({id,token,amount,priceSats}))});
    }}>{t("Conferma conversione","Confirm conversion")} · {chosen.length}</button>
  </details>;
}

export default function Valuation() {
  const {t,lang} = useAdminI18n();
  const [state,setState] = useState(null), [draft,setDraft] = useState(null);
  const [busy,setBusy] = useState(false), [message,setMessage] = useState("");
  const [version,setVersion] = useState(0);
  const edit = patch => { setDraft({...draft,...patch}); setMessage(""); };
  async function run(action,body) {
    setBusy(true); setMessage("");
    try {
      const {data} = await (action==="load" ? api.get(path+"?catalog=1") : action==="save" ?
        api.put(path,body) : api.post(path+"/"+action,body));
      setState(data); setDraft(data.config); setVersion(v=>v+1);
      if (action!=="load") setMessage(t("Salvataggio completato.","Saved."));
    } catch(e) {
      const code = e.response?.data?.error;
      setMessage(code==="ACTIVE" ? t("Prima riporta i prodotti automatici a prezzo fisso.","Switch automatic products to fixed pricing first.") :
        code==="CONFLICT" ? t("Dati cambiati. Ricarica e verifica la selezione.","Data changed. Reload and check your selection.") :
        t("Operazione non riuscita. Verifica i valori e la quotazione.","Operation failed. Check values and rate."));
    } finally { setBusy(false); }
  }
  useEffect(()=>{run("load");},[]);
  if (!state) return <p role="status">{message || t("Caricamento…","Loading…")}</p>;
  const c = draft, dirty = JSON.stringify(c)!==JSON.stringify(state.config);
  const advanced = c.enabled || c.artist;
  return <div className="vp">
    <Link to="../preferences">← {t("Preferenze","Preferences")}</Link>
    <h1>{t("Valutazione e prezzi","Valuation & Pricing")}</h1>
    <p>{t("Il valore di riferimento resta privato. I clienti vedono e pagano solo in sats.","Reference values stay private. Customers see and pay only in sats.")}</p>
    <fieldset disabled={busy}>
      <div className="vp-panel">
        <div className="vp-grid">
          <label className="vp-check"><input type="checkbox" checked={c.enabled} onChange={e=>edit({enabled:e.target.checked})}/>{t("Prezzi automatici","Automatic pricing")}</label>
          <label className="vp-check"><input type="checkbox" checked={c.artist} onChange={e=>edit({artist:e.target.checked})}/>{t("Coefficiente d’artista","Artist Coefficient")}</label>
        </div>
        <div className="vp-grid">
          <label>{t("Valuta di riferimento","Reference currency")}
            <select value={c.currency} onChange={e=>edit({currency:e.target.value})}>{currencies.map(code=>
              <option key={code} value={code}>{code} · {new Intl.DisplayNames([lang],{type:"currency"}).of(code)}</option>)}</select></label>
          {c.enabled && <Mode value={c.mode} onChange={mode=>edit({mode})} label={t("Nuovi prodotti","New products")}/>}
          {c.artist && <Field label={t("Coefficiente globale","Global coefficient")} value={c.coefficient} onChange={coefficient=>edit({coefficient})}/>}
        </div>
        {c.artist && <p>{t("(Base + altezza) in cm × coefficiente. I valori già approvati restano invariati.","(Width + height) in cm × coefficient. Approved amounts stay unchanged.")}</p>}
        {advanced && <details>
          <summary>{t("Quotazioni e arrotondamento","Rates and rounding")}</summary>
          <div className="vp-grid">
            <label>{t("Fonte","Feed")}<select value={c.source} onChange={e=>edit({source:e.target.value})}>
              <option value="mempool">Mempool.space</option><option value="self" disabled={!state.self}>Mempool · self-hosted</option></select></label>
            <label>{t("Arrotonda per eccesso","Round up")}<select value={c.step} onChange={e=>edit({step:Number(e.target.value)})}>
              {steps.map(n=><option key={n} value={n}>{fmt(n,lang)} sats</option>)}</select></label>
            {[
              ["minutes","Controllo in minuti · 5–1440","Check minutes · 5–1440"],
              ["hours","Aggiornamento in ore · 1–720","Update hours · 1–720"],
              ["threshold","Variazione % · 0,01–30","Change % · 0.01–30"],
              ["maxHours","Scadenza in ore · 1–720","Maximum age in hours · 1–720"]
            ].map(([key,it,en])=><Field key={key} label={t(it,en)} integer={key!=="threshold"} value={c[key]}
              onChange={v=>edit({[key]:key==="threshold" ? v : Number(v)})}/>)}
          </div>
          <p>{t("L’istanza privata e Kraken richiedono configurazione sul server.","Private instances and Kraken require server configuration.")}</p>
        </details>}
        {!dirty && advanced && <Quote state={state}/>}
        <div className="vp-actions">
          <button className="vp-save" type="button" disabled={!dirty} onClick={()=>run("save",{config:c,revision:state.revision})}>
            {busy ? t("Salvo…","Saving…") : t("Salva impostazioni","Save settings")}</button>
          <button type="button" onClick={()=>run("load")}>{t("Ricarica","Reload")}</button>
          <span>{dirty ? t("Modifiche da salvare","Unsaved changes") : t("Prodotti automatici","Automatic products")+" · "+state.active}</span>
        </div>
      </div>
      {message && <p role="status" className="vp-feedback">{message}</p>}
      {!dirty && c.enabled && <Conversion key={version} state={state} run={run}/>}
      {!dirty && state.backups.length>0 && <details className="vp-panel">
        <summary>{t("Ripristina prezzi","Restore prices")}</summary>
        {state.backups.map(b=><button key={b.id} type="button" onClick={()=>{
          if (window.confirm(t("Ripristinare i prezzi precedenti?","Restore previous prices?"))) run("restore",{id:b.id,confirm:true});
        }}>{date(b.created,lang)} · {b.count} ↶</button>)}
      </details>}
      <Simulator currency={c.currency}/>
    </fieldset>
  </div>;
}
