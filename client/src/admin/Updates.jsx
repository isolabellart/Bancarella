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
  const [offer,setOffer]=useState("");
  const [access,setAccess]=useState(""),[choices,show]=useState(null);
  async function search(){
    setBusy(true);setNotice("");show(null);
    try{
      const {data}=await api.post(base+"/catalog",{access},{headers:headers()});
      show(data.items);setOffer(data.offer||"");
      if(!data.items.length)setNotice(t("Nessuna versione compatibile più recente.","No newer compatible version found."));
    }catch{setNotice(t("Canale non raggiungibile o accesso non valido.","Channel unavailable or invalid access."))}
    finally{setBusy(false)}
  }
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
    try {
      await api.post(
        base + "/apply",
        { operation, access:operation==="download"?access:undefined,sequence:item?.sequence??info.runtime?.next?.sequence,digest:item?.digest??info.runtime?.next?.digest,envelope: candidate?.envelope, pin, password, code },
        { headers: headers() },
      );
      setCandidate(null);
      if(operation==="download"){show(null);setAccess("")}
      setList(null);
      await refresh();
      setNotice(["runtime","download"].includes(operation)?t("Richiesta in coda. Verifica lo stato dopo il riavvio.","Queued. Check status after restart."):
        t(
          "Operazione riuscita. Ricarica la pagina per usare la versione attiva.",
          "Done. Reload to use the active version.",
        ),
      );
    } catch {
      failed();
    } finally {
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
        {busy && <progress />}
        {notice}
      </p>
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
              <fieldset disabled={busy}>
                {!extensions && info.runtime && <section>
                  <h2>{t("Applicazione completa","Full application")} · v{info.runtime.active}</h2>
                  <p>{info.runtime.pending?t("In coda","Queued"):info.runtime.result}</p>
                  {info.runtime.online&&<>
                    <p>{t("Il codice serve a trovare gli aggiornamenti inclusi. La versione installata continua a funzionare anche senza rinnovo.","The code finds eligible updates. Your installed version keeps working without renewal.")}</p>
                    <label>{t("Codice di accesso facoltativo","Optional access code")}
                      <input autoComplete="off" type="password" value={access} onChange={e=>{setAccess(e.target.value.trim());show(null)}}/>
                    </label>
                    <button type="button" disabled={info.runtime.pending} onClick={search}>{t("Cerca aggiornamenti","Check for updates")}</button>
                    {offer&&<p><a href={offer} target="_blank" rel="noopener noreferrer">{t("Altre edizioni ufficiali","Other official editions")}</a></p>}
                    {choices?.map(item=><article key={item.digest}>
                      <h3>{item.edition} · v{item.sequence}</h3>
                      <p>{item.notes} · {Math.ceil(item.bytes/1048576)} MiB</p>
                      <p>{t("Inserisci sotto la credenziale, il secondo fattore se attivo e una nuova frase di backup. Il negozio si riavvierà.","Enter credentials, any second factor and a new backup passphrase below. The shop will restart.")}</p>
                      <button disabled={!ready||info.runtime.pending} onClick={()=>apply("download",item)}>{t("Scarica, verifica e installa","Download, verify and install")}</button>
                    </article>)}
                  </>}
                  {info.runtime.next && <><p>v{info.runtime.next.sequence} · {info.runtime.next.notes}</p>
                    <button disabled={!ready||info.runtime.pending} onClick={()=>apply("runtime")}>{t("Aggiorna applicazione","Update application")}</button></>}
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
