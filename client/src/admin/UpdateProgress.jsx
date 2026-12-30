import React from "react";
import {useAdminI18n} from "./i18n.jsx";
export const pendingUpdate=p=>["checking","backup","download","verify","staging","health","queued"].includes(p?.phase);
export default function UpdateProgress({item:p,connection}){
 const {t}=useAdminI18n();
 if(!p&&!connection)return null;
 const errors={
  checking:t("Controlla il canale, la versione, lo spazio e gli ordini aperti prima di riprovare.","Check channel, version, free space and open orders before retrying."),
  unresolved:t("Riconcilia i pagamenti in sospeso o da verificare prima di riprovare.","Reconcile pending payments before retrying."),
  backup:t("Backup non confermato. Controlla la configurazione e lo spazio disponibile.","Backup unconfirmed. Check configuration and available space."),
  download:t("Download interrotto. Controlla la rete, lo spazio e l’accesso al canale.","Download interrupted. Check connection, storage and channel access."),
  verify:t("Pacchetto non verificato. Controlla la fonte e richiedi di nuovo la versione firmata.","Package unverified. Check the source and request the signed release again."),
  health:t("Controllo non superato. Verifica la versione attiva.","Check failed. Verify the active version."),
  staging:t("Installazione non confermata. Controlla la versione attiva e gli ordini prima di riprovare.","Installation unconfirmed. Check the active version and orders before retrying."),
  space:t("Spazio insufficiente. Verifica lo spazio disponibile e conserva i backup.","Insufficient space. Check free space and keep your backups."),
  storage:t("Stato non disponibile. Controlla spazio e permessi del servizio.","Status unavailable. Check storage and service permissions.")
 };
 const phase=p?.phase,measured=p?.total>0,final=phase==="installed"||phase==="rollback";
 const message={
  disabled:t("Estensione disattivata.","Extension disabled."),
  installed:t("Aggiornamento verificato. Versione attiva","Update verified. Active version"),
  rollback:t("Aggiornamento annullato. Ripristino verificato, versione attiva","Update rolled back. Recovery verified, active version"),
  failed:errors[p?.reason]||errors.staging,
  interrupted:t("Operazione interrotta. Controlla la versione attiva prima di riprovare.","Operation interrupted. Check the active version before retrying."),
  unavailable:errors.storage,
  checking:t("Controllo della versione e dei requisiti…","Checking version and prerequisites…")
 }[phase];
 const steps=[
  ["backup",t("Creazione backup di sicurezza","Creating a safety backup"),p?.backupVerified],
  ...(measured||phase==="download"?[["download","Download "+(p.target||""),measured&&p.received===p.total]]:[]),
  ["verify",t("Verifica integrità e firme digitali","Verifying integrity and signatures"),(measured||p?.slot)&&["staging","health","queued"].includes(phase)],
  ["staging",t("Installazione nuova versione","Installing the new version"),phase==="health"],
  ...(!p?.slot?[["restart",t("Riavvio dell’applicazione","Restarting the application"),false]]:[]),
  ["health",t("Verifica del funzionamento","Health check"),false]
 ];
 const application=t("Applicazione completa","Full application");
 const target=p?.slot==="packing-list"?t("Estensioni","Extensions"):p?.slot==="web"?"Web":p?.target||application;
 const conversion=p?.target==="Bancarella Plus"&&p?.source==="Bancarella";
 return <section className="bc-update-progress" aria-live="polite" data-phase={phase}>
  {p?.sequence>0&&<div className="bc-update-heading">
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" aria-hidden="true">
      <path d="M12 2 3 7v10l9 5 2-1M3 7l9 5 9-5-9-5M12 12v10M7 5l9 5M21 7v4M16 16l2 2 4-4"/>
    </svg>
    <div><strong>{conversion?t("Passaggio a ","Switch to "):""}{target}</strong>
    <small>{!p.slot&&target!==application?application+" · ":""}{p.previous>0?"v"+p.previous+" → ":""}v{p.sequence}</small></div>
  </div>}
  {connection&&<p role="alert">{connection}</p>}
  {message&&<p>{message}{final?(p.slot&&!p.active?t(" · versione integrata"," · bundled version"):" · v"+p.active):""}</p>}
  {pendingUpdate(p)&&phase!=="checking"&&<ol>{steps.map(([key,label,done])=>{
   const current=!done&&key===phase;
   return <li key={key} className={done?"done":current?"current":""}>
    <span aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16">
      {current?<><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor"/><path d="M2 5a6.5 6.5 0 0 0 3 9" stroke="var(--admin-text)" fill="none"/></>:<>
       <circle cx="8" cy="8" r="7" fill="currentColor"/>{done&&<path d="m5 8 2 2 4-5" stroke="#112216" strokeWidth="1.5" fill="none"/>}</>}
    </svg></span>
    <div>{label}
     {key==="backup"&&done&&<small>{t("Backup cifrato creato e verificato","Encrypted backup created and verified")}</small>}
     {key==="download"&&measured&&<small>{Math.floor(100*p.received/p.total)}% · {p.received} / {p.total} byte</small>}
     {current&&!connection&&<small>{t("Operazione in corso…","In progress…")}</small>}
    </div>
    {done&&<small>{t("Completato","Completed")}</small>}
   </li>
  })}</ol>}
  {phase==="queued"&&<p>{t("Richiesta registrata. Attendo il riavvio e la verifica del servizio.","Request recorded. Waiting for restart and service verification.")}</p>}
  {pendingUpdate(p)&&<p>{t("Non chiudere questa pagina durante l’operazione.","Keep this page open during the update.")}</p>}
  {p?.id&&<details><summary>{t("Dettagli tecnici","Technical details")}</summary>
   <code>{p.id} · r{p.revision} · {new Date(p.at).toISOString()} · {p.reason||p.phase}</code>
   {p.backupVerified&&<small>{t("Backup cifrato verificato","Encrypted backup verified")}</small>}
   {measured&&<small>{p.received} / {p.total} byte</small>}
  </details>}
 </section>
}
