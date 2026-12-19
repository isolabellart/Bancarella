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
  async function apply(operation) {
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
        { operation, sequence:info.runtime?.next?.sequence,digest:info.runtime?.next?.digest,envelope: candidate?.envelope, pin, password, code },
        { headers: headers() },
      );
      setCandidate(null);
      setList(null);
      await refresh();
      setNotice(operation==="runtime"?t("Richiesta in coda. Verifica lo stato dopo il riavvio.","Queued. Check status after restart."):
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
                  "Solo interfaccia web. Il backend resta invariato.",
                  "Web interface only. The backend stays unchanged.",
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
                "Installazione disabilitata. Mancano le chiavi ufficiali o l’ambiente non è compatibile.",
                "Installation disabled. Trusted keys are missing or this environment is incompatible.",
              )}
            </p>
          ) : (
            <>
              <fieldset disabled={busy}>
                {!extensions && info.runtime && <section>
                  <h2>{t("Applicazione completa","Full application")} · v{info.runtime.active}</h2>
                  <p>{info.runtime.pending?t("In coda","Queued"):info.runtime.result}</p>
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
          {extensions && (
            <h2>{info.edition && info.edition!=="Bancarella" ? info.edition+" · "+t("Installata","Installed") : "Bancarella Plus · "+t("Non installata","Not installed")}</h2>
          )}
        </>
      )}
    </section>
  );
}
