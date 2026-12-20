import React, { useEffect, useState } from "react";
import api from "../services/api.js";
import { useAdminI18n } from "./i18n.jsx";

export default function Digital() {
  const { t } = useAdminI18n();
  const [state,set]=useState(null), [notice,say]=useState(""), [busy,wait]=useState(false);
  const [creating,create]=useState(false), [editing,edit]=useState(null), [filter,select]=useState("all"), [query,search]=useState("");
  const path="/admin/digital";
  const labels={draft:t("Bozza","Draft"),active:t("Attivo","Active"),withdrawn:t("Ritirato","Withdrawn"),archived:t("Archiviato","Archived"),inactive:t("Non attivo (precedente)","Inactive (legacy)")};
  const errors={DUPLICATE_VERSION:t("Esiste già un prodotto con questo titolo e versione. Scegli una versione diversa o modifica quello esistente.","This title and version already exist. Choose another version or edit the existing item."),INVALID_METADATA:t("Controlla titolo, versione e prezzo intero in sats.","Check title, version and whole-sat price."),FILE_SIZE:t("Scegli un file non vuoto fino a 8 MiB.","Choose a non-empty file up to 8 MiB."),HAS_ORDERS:t("Il prodotto ha ordini associati. Archivialo per conservare gli accessi.","Orders exist. Archive the product to preserve access."),ACTIVE:t("Ritira prima il prodotto.","Withdraw the product first."),NOT_FOUND:t("Prodotto non trovato. Aggiorna l’elenco.","Product not found. Refresh the list.")};
  async function refresh(){set((await api.get(path)).data);}
  useEffect(()=>{refresh().catch(()=>say(t("Impossibile caricare l’elenco.","Unable to load the list.")));},[]);
  async function save(action,item,form){
    if(busy)return;
    const fields=form?Object.fromEntries(new FormData(form)):null;
    wait(true);say("");
    try {
      const {csrf}=(await api.get("/admin/security")).data, headers={"X-BC-CSRF":csrf};
      if(action==="create"){
        const {title,version,price,file}=fields;
        if(!file?.size||file.size>8388608){say(errors.FILE_SIZE);return;}
        await api.post(path,file,{params:{title,version,price},headers:{...headers,"Content-Type":"application/octet-stream"}});
        create(false);select("all");search("");
      }else if(action==="toggle"){
        await api.post(path+"/availability",{id:item.id,active:!item.active},{headers});
      }else{
        const payload={id:item.id,action};
        if(action==="edit")Object.assign(payload,{title:item.protected?item.title:fields.title,version:item.protected?item.version:fields.version,sats:Number(fields.price)});
        await api.post(path+"/manage",payload,{headers});
        edit(null);
      }
      say(t("Operazione completata.","Saved successfully."));
      try{await refresh();}catch{say(t("Salvataggio riuscito. Ricarica la pagina per vedere il risultato.","Saved. Reload the page to see the result."));}
    }catch(e){
      say(errors[e.response?.data?.code]||(e.response?.status===413?errors.FILE_SIZE:t("Operazione non completata. I dati non sono stati confermati. Riprova.","Operation not completed. Data was not confirmed. Try again.")));
    }finally{wait(false);}
  }
  const fields=(item,upload)=> <>
    <label>{t("Titolo","Title")}<input name="title" defaultValue={item?.title} maxLength="100" required disabled={item?.protected}/></label>
    <label>{t("Versione (es. 1.0)","Version (e.g. 1.0)")}<input name="version" defaultValue={item?.version||"1.0"} maxLength="30" pattern="[a-zA-Z0-9_.\-]+" required disabled={item?.protected}/></label>
    <label>{t("Prezzo in sats","Price in sats")}<input name="price" type="number" min="1" max="2100000000000000" step="1" defaultValue={item?.sats} required/></label>
    {upload&&<label>File · 8 MiB<input name="file" type="file" required/></label>}
    <button>{t("Salva","Save")}</button>
  </>;
  const assets=state?.assets.filter(a=>(filter==="all"||a.state===filter)&&[a.title,a.version].join(" ").toLowerCase().includes(query.toLowerCase()))||[];
  return <section className="bc-safe">
    <h1>{t("Prodotti digitali","Digital products")}</h1>
    <p>{state?.enabled?t("I prodotti attivi appaiono nel piè di pagina della vetrina. Pagamento Lightning, senza spedizione.","Active products appear in the shop footer. Lightning checkout, no shipping."):t("Vendita disattivata. Puoi organizzare i tuoi file senza pubblicarli.","Sales disabled. Manage files without publishing.")}</p>
    <p role="status">{notice}</p>
    <button disabled={busy} onClick={()=>create(!creating)}>{creating?t("Annulla","Cancel"):t("Nuovo prodotto digitale","New digital product")}</button>
    {creating&&<form onSubmit={e=>{e.preventDefault();save("create",null,e.currentTarget);}}><fieldset disabled={busy}>{fields(null,true)}</fieldset></form>}
    <label>{t("Cerca","Search")}<input value={query} onChange={e=>search(e.target.value)}/></label>
    <label>{t("Stato","Status")}<select value={filter} onChange={e=>select(e.target.value)}><option value="all">{t("Tutti","All")}</option>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    {state&&!assets.length&&<p>{t("Nessun prodotto trovato.","No products found.")}</p>}
    {assets.map(a=><article key={a.id}>
      <h2>{a.title}</h2><p>{labels[a.state]} · {a.version} · {a.sats} sats</p>
      <button disabled={busy} onClick={()=>edit(editing===a.id?null:a.id)}>{t("Modifica","Edit")}</button>{" "}
      {a.state!=="archived"&&<button disabled={busy} onClick={()=>save("toggle",a)}>{a.active?t("Ritira","Withdraw"):t("Attiva","Activate")}</button>}
      {a.state==="archived"&&<button disabled={busy} onClick={()=>save("toggle",a)}>{t("Riattiva","Reactivate")}</button>}
      {a.state!=="archived"&&<button disabled={busy} onClick={()=>save("archive",a)}>{t("Archivia","Archive")}</button>}
      {!a.active&&!a.protected&&<button disabled={busy} onClick={()=>{if(window.confirm(t("Eliminare definitivamente il file e il prodotto?","Permanently delete the file and product?")))save("delete",a);}}>{t("Elimina","Delete")}</button>}
      {!!a.protected&&<p>{t("Ordini associati: file e identità protetti. Puoi modificare il prezzo o archiviare.","Existing orders: file and identity protected. You can change the price or archive.")}</p>}
      {editing===a.id&&<form onSubmit={e=>{e.preventDefault();save("edit",a,e.currentTarget);}}><fieldset disabled={busy}>{fields(a,false)}</fieldset></form>}
      <details><summary>{t("Dettagli file","File details")}</summary><p>{a.bytes} B · SHA-256 {a.hash}</p></details>
    </article>)}
  </section>;
}
