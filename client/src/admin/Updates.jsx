import UpdateProgress,{pendingUpdate} from "./UpdateProgress.jsx";
import React, { useEffect, useState } from "react";
import api from "../services/api.js";
import { useAdminI18n } from "./i18n.jsx";

export default function Updates({ extensions = false }) {
  const { t } = useAdminI18n();
  const [info, setInfo] = useState(null),
    [notice, setNotice] = useState(""),
    [candidate, setCandidate] = useState(null);
  const [pin, setPin] = useState(""),
    [code, setCode] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [list, setList] = useState(null);
  const [offer,setOffer]=useState(null);
  const statusRef=React.useRef(null);
  const [watch,setWatch]=useState(null),[connection,setConnection]=useState("");
  const preferenceKey="bc-hide-release-offer";
  const [hideOffer,setHideOffer]=useState(()=>{
    try{return localStorage.getItem(preferenceKey)==="1"}catch{return false}
  });
  const dismissOffer=()=>{
    setHideOffer(true);
    try{localStorage.setItem(preferenceKey,"1")}catch{}
  };
  useEffect(()=>{
    if(!offer)return;
    const remaining=offer.expires-Date.now();
    if(remaining<=0){setOffer(null);return}
    const timer=setTimeout(()=>setOffer(null),Math.min(remaining,2147483647));
    return ()=>clearTimeout(timer);
  },[offer]);
  const [access,setAccess]=useState(""),[choices,show]=useState(null);
  async function search(){
    setBusy(true);setNotice("");show(null);setOffer(null);
    try{
      const {data}=await api.post(base+"/catalog",{access},{headers:headers()});
      show(data.items);setOffer(info?.edition==="Bancarella"?data.offer||null:null);
      if(!data.items.length)setNotice(t("Nessuna versione compatibile più recente.","No newer compatible version found."));
    }catch{setNotice(t("Canale non raggiungibile o accesso non valido.","Channel unavailable or invalid access."))}
    finally{setBusy(false)}
  }
  useEffect(()=>{
    const clear=()=>setOffer(null);
    window.addEventListener("offline",clear);
    return ()=>window.removeEventListener("offline",clear);
  },[]);
  const base = "/admin/updates";
  const failed = () =>
    setNotice(
      t(
        "Operazione rifiutata. Verifica pacchetto, versione, credenziali, ordini aperti e spazio.",
        "Request refused. Check package, version, credentials, pending orders and disk space.",
      ),
    );
  async function refresh() {
    const [state, identity] = await Promise.all([
      api.get(base),
      api.get("/admin/security"),
    ]);
    setInfo({ ...state.data, ...identity.data });
  }
  useEffect(() => {
    refresh().catch(failed);
  }, []);
  const observed=info?.progress;
  const polling=!extensions && (!!watch || pendingUpdate(observed));
  useEffect(()=>{
    if(watch && observed?.id && observed.id!==watch.before)
      statusRef.current?.scrollIntoView?.({block:"start"});
  },[observed?.id,watch?.before]);
  useEffect(()=>{
    if(!polling)return;
    let stopped=false,timer,attempts=0,misses=0;
    const poll=async()=>{
      try {
        const {data}=await api.get(base,{timeout:5000});
        if(stopped)return;
        if(!data?.runtime)throw Error();
        const p=data.progress;
        if(watch && (!p || p.id===watch.before || (watch.id && p.id!==watch.id))){
          if(!watch.sending && ++misses>=5){
            setWatch(null);
            setConnection(t("Esito non confermato. Ricarica e controlla la versione attiva prima di riprovare.","Outcome unconfirmed. Reload and check the active version before retrying."));
            return;
          }
        }else{
          setInfo(old=>({...old,...data}));
          setConnection("");attempts=0;
          if(!pendingUpdate(p)){
            setWatch(null);setNotice("");return;
          }
        }
      } catch(err) {
        if(stopped)return;
        if([401,403].includes(err.response?.status)){
          setWatch(null);setInfo(old=>({...old,progress:null,csrf:null}));
          setConnection(t("Accedi di nuovo per verificare l’esito in Aggiornamenti.","Sign in again to check the result in Updates."));
          return;
        }
        attempts++;
        setConnection(attempts>12?t("Servizio ancora irraggiungibile. Verifica il supervisore. Riconnessione automatica in corso, non ripetere l’installazione.","Service still unavailable. Check the supervisor. Reconnecting automatically, do not resubmit."):
          t("Riconnessione in corso. Attendo la verifica della versione attiva…","Reconnecting. Waiting for verification of the active version…"));
      }
      if(!stopped)timer=setTimeout(poll,attempts?Math.min(5000,500*attempts):550);
    };
    poll();
    return ()=>{stopped=true;clearTimeout(timer)};
  },[polling,watch,t]);
  const headers = () => ({ "X-BC-CSRF": info.csrf });
  async function inspect(file) {
    setNotice("");
    setCandidate(null);
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 6 * 1024 ** 2) throw Error();
      const envelope = JSON.parse(await file.text());
      const { data } = await api.post(
        base + "/inspect",
        { envelope },
        { headers: headers() },
      );
      if (data.id !== (extensions ? "packing-list" : "web")) throw Error();
      setCandidate({ ...data, envelope });
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  }
  async function apply(operation,item) {
    if (
      !confirm(
        t(
          "Creare un backup cifrato e procedere?",
          "Create an encrypted backup and proceed?",
        ),
      )
    )
      return;
    setBusy(true);
    setNotice("");
    const full=operation==="download"||operation==="runtime";
    const before=info.progress?.id;
    setConnection("");
    if(full)setWatch({before,sending:true});
    try {
      const response=await api.post(
        base + "/apply",
        { operation, access:operation==="download"?access:undefined,sequence:item?.sequence??info.runtime?.next?.sequence,digest:item?.digest??info.runtime?.next?.digest,envelope: candidate?.envelope, pin, password, code },
        { headers: headers() },
      );
      setCandidate(null);
      if(operation==="download"){show(null);setAccess("");setOffer(null)}
      setList(null);
      if(full){
        setWatch({before,id:response.data?.operationId});return;
      }
      await refresh();
      setNotice(
        t(
          "Operazione riuscita. Ricarica la pagina per usare la versione attiva.",
          "Done. Reload to use the active version.",
        ),
      );
    } catch(error) {
      if(!full)failed();
      else if([400,401,403,429].includes(error.response?.status)){
        setWatch(null);
        setNotice(error.response.status===429?t("Attendi prima di riprovare.","Wait before retrying."):t("Verifica la sessione, le credenziali e il secondo fattore.","Check session, credentials and second factor."));
      }else{
        setWatch({before});
      }
    } finally {
      if(full)setAccess("");
      setPin("");
      setPassword("");
      setCode("");
      setBusy(false);
    }
  }
  const installed = extensions ? info?.packing : info?.web;
  const ready =
    pin &&
    password.length >= 16 &&
    pin !== password &&
    (!info?.enabled || /^\d{6}$/.test(code));
  return (
    <section className="bc-safe">
      <h1>
        {extensions
          ? t("Estensioni", "Extensions")
          : t("Aggiornamenti", "Updates")}
      </h1>
      <p role="status">
        {busy && !watch && <progress />}
        {notice}
      </p>
      {!extensions&&<div ref={statusRef} style={{scrollMarginTop:"5rem"}}><UpdateProgress item={watch&&watch.before===observed?.id?null:observed} connection={connection}/></div>}
      {!extensions&&info?.csrf===null&&<a href="/admin">{t("Accedi","Sign in")}</a>}
      {info && (
        <>
          {!extensions && <p className="font-semibold">{t("Edizione installata", "Installed edition")} · {info.edition}</p>}
          <h2>
            {extensions
              ? t("Lista di imballaggio", "Packing list")
              : t("Vetrina e Admin", "Storefront and Admin")}{" "}
            ·{" "}
            {installed
              ? "v" + installed
              : extensions
                ? t("Non installata", "Not installed")
                : t("Versione di base", "Bundled version")}
          </h2>
          <p>
            {extensions
              ? t(
                  "Riepiloga i prodotti da preparare per gli ordini pagati.",
                  "List items to pack for paid orders.",
                )
              : t(
                  "I pacchetti web aggiornano la vetrina. Usa Applicazione completa per aggiornare anche il server.",
                  "Web packages update the storefront. Use Full application to update the server too.",
                )}
          </p>
          <p>{extensions ? info.extensionNotes : info.notes}</p>
          {extensions && !!installed && (
            <>
              <button
                onClick={() =>
                  api
                    .get(base + "/packing-list")
                    .then((r) => setList(r.data))
                    .catch(failed)
                }
              >
                {t("Apri elenco", "Show list")}
              </button>
              {list?.length === 0 && (
                <p>{t("Nessun ordine da preparare", "No orders to pack")}</p>
              )}
              {list?.map((row) => (
                <p key={row.order}>
                  {row.order} ·{" "}
                  {row.items.map((i) => i.qty + " × " + i.title).join(", ")}
                </p>
              ))}
            </>
          )}
          {!info.available ? (
            <p>
              {t(
                "Canale di produzione disattivato o non configurato. Mancano le chiavi ufficiali o l’ambiente non è compatibile.",
                "Production channel disabled or not configured. Trusted keys are missing or this environment is incompatible.",
              )}
            </p>
          ) : (
            <>
              <fieldset disabled={busy||polling||info.csrf===null}>
                {!extensions && info.runtime && <section>
                  <h2>{t("Applicazione completa","Full application")} · v{info.runtime.active}</h2>
                  {!observed&&info.runtime.pending&&<p>{t("In coda","Queued")}</p>}
                  {info.runtime.online&&<>
                    <p>{t("Il codice serve a trovare gli aggiornamenti inclusi. La versione installata continua a funzionare anche senza rinnovo.","The code finds eligible updates. Your installed version keeps working without renewal.")}</p>
                    <label>{t("Codice di accesso facoltativo","Optional access code")}
                      <input autoComplete="off" type="password" value={access} onChange={e=>{setAccess(e.target.value.trim());show(null);setOffer(null)}}/>
                    </label>
                    <button type="button" disabled={info.runtime.pending} onClick={search}>{t("Cerca aggiornamenti","Check for updates")}</button>
                    {offer&&offer.expires>Date.now()&&<p>{hideOffer?
                      <button type="button" onClick={()=>{setHideOffer(false);try{localStorage.removeItem(preferenceKey)}catch{}}}>{t("Mostra collegamento nascosto","Show hidden link")}</button>:
                      <><a href={offer.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{t("Scopri Bancarella Plus","Discover Bancarella Plus")}</a>{" · "}<button type="button" onClick={dismissOffer}>{t("Nascondi","Hide")}</button></>}</p>}
                  </>}

                </section>}
                <label>
                  {t("Importa pacchetto firmato", "Import signed package")}
                  <input
                    type="file"
                    accept=".bcupdate"
                    onChange={(e) => inspect(e.target.files[0])}
                  />
                </label>
                {candidate && (
                  <p>
                    {t("Firma verificata", "Signature verified")} · v
                    {candidate.sequence} · {candidate.notes}
                  </p>
                )}
                <label>
                  {t("PIN o password Admin", "Admin PIN or password")}
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                  />
                </label>
                {info.enabled && (
                  <label>
                    {t("Nuovo codice 2FA", "Fresh 2FA code")}
                    <input
                      inputMode="numeric"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  {t(
                    "Password del backup locale · minimo 16 caratteri",
                    "Local backup passphrase · at least 16 characters",
                  )}
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                {!extensions&&<>
                    {choices?.map(item=><article key={item.digest}>
                      <h3 className="bc-update-title">{item.edition} · v{item.sequence}</h3>
                      <p>{item.notes} · {Math.ceil(item.bytes/1048576)} MiB</p>
                      <button disabled={!ready||info.runtime.pending} onClick={()=>apply("download",item)}>{t("Scarica, verifica e installa","Download, verify and install")}</button>
                    </article>)}
                  {info.runtime?.next && <><p>v{info.runtime?.next.sequence} · {info.runtime?.next.notes}</p>
                    <button disabled={!ready||info.runtime.pending} onClick={()=>apply("runtime")}>{t("Aggiorna applicazione","Update application")}</button></>}
                </>}
                <div className="bc-actions">
                  <button
                    disabled={!candidate || !ready}
                    onClick={() => apply("install")}
                  >
                    {t("Installa", "Install")}
                  </button>
                  {!!installed && (
                    <button
                      disabled={!ready}
                      onClick={() => apply(extensions ? "disable" : "rollback")}
                    >
                      {extensions
                        ? t("Disattiva", "Disable")
                        : t("Ripristina versione precedente", "Roll back")}
                    </button>
                  )}
                </div>
              </fieldset>
            </>
          )}
          {extensions && info.edition && info.edition!=="Bancarella" && (
            <h2>{info.edition} · {t("Installata","Installed")}</h2>
          )}
        </>
      )}
    </section>
  );
}
