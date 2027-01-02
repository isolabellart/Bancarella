import { uploadBackup } from "./uploadBackup.js";
import React, { useEffect, useState } from "react";
import api from "../services/api.js";
import QR from "../components/QR.jsx";
import { useAdminI18n } from "./i18n.jsx";
import "./security.css";

function download(data, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(data);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
export default function Security({ backup = false }) {
  const { t } = useAdminI18n();
  const [info, setInfo] = useState(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(null),
    [saved, setSaved] = useState(false),
    [pin, setPin] = useState(""),
    [code, setCode] = useState("");
  const [password, setPassword] = useState(""),
    [repeat, setRepeat] = useState(""),
    [file, setFile] = useState(null);
  async function load() {
    setInfo((await api.get("/admin/security")).data);
  }
  useEffect(() => {
    load().catch(() => setNotice(t("Accedi di nuovo.", "Sign in again.")));
  }, []);
  useEffect(() => {
    if (!setup) return;
    const timeout = setTimeout(() => {
      setSetup(null);
      setSaved(false);
    }, 300000);
    return () => clearTimeout(timeout);
  }, [setup]);
  const last = info?.recovery?.lastBackup
    ? JSON.parse(info.recovery.lastBackup)
    : null;
  const date = (at) => new Date(at).toLocaleString();
  const size = (n) => (n / 1048576).toFixed(2) + " MiB";
  const due =
    info?.recovery?.reminder &&
    (!last ||
      Date.now() - Date.parse(last.utc) > info.recovery.reminder * 86400000);
  async function run(action, extra = {}) {
    if (busy) return;
    if (
      ["password","disable", "regenerate", "revoke", "stage"].includes(action) &&
      !confirm(t("Confermi questa operazione?", "Confirm this operation?"))
    )
      return;
    setBusy(true);
    setNotice("");
    const credentials = { pin, code: code.trim() },
      config = { headers: { "X-BC-CSRF": info.csrf } };
    const path = "/admin/" + (backup ? "recovery/" : "security/") + action;
    try {
      let body = { ...credentials, ...extra };
      if (action === "backup") {
        body.password = password;
        config.responseType = "blob";
        config.onDownloadProgress = (p) =>
          setNotice(t("Scaricati ", "Downloaded ") + size(p.loaded));
      } else if (action === "verify" || action === "stage") {
        body = null;
      } else if (action === "reminder") body = extra;
      const { data } = body === null
        ? await uploadBackup(api, action, { ...credentials, password }, file, config.headers,
            (offset,total,retry) => setNotice(offset === total
              ? t("Trasferimento completato. Verifica in corso…","Upload complete. Verifying…")
              : (retry ? t("Ripresa da ","Resuming at ") : t("Ricevuti ","Received ")) +
                size(offset) + " / " + size(total)))
        : await api.post(path, body, config);
      if(action==="password"){window.location.replace("/admin");return}
      let message = t("Operazione completata.", "Done.");
      if (action === "backup") {
        download(
          data,
          "bancarella-backup-" +
            new Date().toISOString().replace(/[:.]/g, "-") +
            ".bcbak",
        );
        message = t(
          "Download richiesto. Verifica la copia sul tuo dispositivo.",
          "Download requested. Verify your local copy.",
        );
      }
      if (["verify", "stage"].includes(action)) {
        message =
          t("Archivio verificato", "Verified backup") +
          " · " +
          date(data.utc) +
          " · " +
          size(data.bytes) +
          (data.stage
            ? " · " +
              t(
                "Copia isolata, bloccata per riconciliazione",
                "Isolated copy, locked for reconciliation",
              ) +
              " · " +
              data.stage
            : "");
      }
      if (action === "begin" || action === "regenerate") {
        setSaved(false);
        setSetup(data);
      }
      if (action === "confirm") {
        setSetup(null);
        setSaved(false);
      }
      setNotice(message);
      await load();
    } catch (e) {
      setNotice(
        e.response?.status === 429
          ? t("Attendi prima di riprovare.", "Wait before retrying.")
          : t(
              "Operazione rifiutata. Verifica accesso, nuovo codice, password, spazio e compatibilità.",
              "Request rejected. Check credentials, fresh code, password, space and compatibility.",
            ),
      );
    } finally {
      setBusy(false);
      setPin("");
      setCode("");
      setPassword("");
      setRepeat("");
    }
  }
  if (!info) return <p role="status">{notice || "…"}</p>;
  const auth = (
    <fieldset disabled={busy}>
      <legend>{t("Conferma identità", "Confirm identity")}</legend>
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
          {t("Nuovo codice dall’app", "Fresh app code")}
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
      )}
    </fieldset>
  );
  const ready = !!pin && (!info.enabled || /^\d{6}$/.test(code));
  return (
    <section className="bc-safe">
      <h1>
        {backup
          ? t("Backup e ripristino", "Backup & Restore")
          : t("Sicurezza", "Security")}
      </h1>
      <div role="status" aria-live="polite">
        {busy && <progress aria-label={t("Elaborazione", "Working")} />}{" "}
        {notice}
      </div>
      {backup ? (
        <div>
          <h2>{t("Proteggi il tuo negozio", "Protect your shop")}</h2>
          <p>
            {t(
              "Ultimo archivio generato sul server",
              "Last archive generated on server",
            )}{" "}
            ·{" "}
            {last
              ? [
                  date(last.utc),
                  size(last.bytes),
                  last.edition,
                  last.version,
                  "SQLite v" + last.schema,
                  "AES-256-GCM",
                ].join(" · ")
              : "—"}
          </p>
          <label>
            {t("Promemoria", "Reminder")}
            <select
              disabled={busy}
              value={info.recovery.reminder}
              onChange={(e) =>
                run("reminder", { days: Number(e.target.value) })
              }
            >
              {[0, 1, 7, 30].map((n, i) => (
                <option value={n} key={n}>
                  {
                    [
                      t("Disattivato", "Off"),
                      t("Ogni giorno", "Daily"),
                      t("Ogni settimana", "Weekly"),
                      t("Ogni 30 giorni", "Every 30 days"),
                    ][i]
                  }
                </option>
              ))}
            </select>
          </label>
          {!!due && (
            <p>
              {t(
                "È ora di salvare una copia esterna.",
                "Time to save an offsite copy.",
              )}
            </p>
          )}
          <p>
            {t(
              "Il backup include credenziali e dati personali. Usa una frase segreta unica di almeno 16 caratteri e conservala separatamente. Se la perdi, non possiamo recuperarla.",
              "Includes credentials and personal data. Use a unique passphrase of at least 16 characters and keep it separately. We cannot recover a lost passphrase.",
            )}
          </p>
          {auth}
          <fieldset disabled={busy}>
            <label>
              {t("Password del backup", "Backup passphrase")}
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label>
              {t("Ripeti per creare un backup", "Repeat to create a backup")}
              <input
                type="password"
                autoComplete="new-password"
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
              />
            </label>
            <button
              disabled={
                !ready ||
                password.length < 16 ||
                password !== repeat ||
                password === pin
              }
              onClick={() => run("backup")}
            >
              {t(
                "Crea e scarica backup cifrato",
                "Create and download encrypted backup",
              )}
            </button>
          </fieldset>
          <h2>{t("Verifica o recupera", "Verify or recover")}</h2>
          <p>
            {t(
              "La copia recuperata resta separata. Il negozio attuale non sarà sostituito. Prima della riapertura riconcilia pagamenti e disponibilità.",
              "Recovery creates a separate copy. Your current shop stays in place. Reconcile payments and stock before reopening.",
            )}
          </p>
          <label>
            {t("Archivio cifrato", "Encrypted archive")}
            <input
              type="file"
              accept=".bcbak" disabled={busy}
              onChange={(e) => setFile(e.target.files[0])}
            />
          </label>
          <div className="bc-actions">
            {["verify", "stage"].map((a, i) => (
              <button
                key={a}
                disabled={busy || !ready || password.length < 16 || !file}
                onClick={() => run(a)}
              >
                {i
                  ? t("Ripristina in area isolata", "Restore in isolation")
                  : t("Verifica backup", "Verify backup")}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <p>
            {t("Verifica in due passaggi", "Two-step verification")} ·{" "}
            {info.enabled
              ? t("Attiva", "Enabled")
              : t("Disattivata · consigliata", "Off · recommended")}
          </p>
          {!info.protectedPin && (
            <p>
              {t(
                "Usi il PIN tradizionale. Configura una password lunga con hash sul server.",
                "Using legacy PIN. Configure a long hashed password on your server.",
              )}
            </p>
          )}
          {info.enabled && (
            <p>
              {t("Codici di recupero rimasti", "Remaining recovery codes")} ·{" "}
              {info.remaining}
            </p>
          )}
          {setup ? (
            <fieldset disabled={busy}>
              {setup.uri && (
                <>
                  <h2>
                    {t(
                      "Scansiona con Proton Authenticator o un’app TOTP",
                      "Scan with Proton Authenticator or another TOTP app",
                    )}
                  </h2>
                  <QR value={setup.uri} size={168} />
                  <details>
                    <summary>
                      {t("Impostazione manuale", "Manual setup")}
                    </summary>
                    <code>{setup.secret}</code>
                  </details>
                </>
              )}
              <h2>
                {t("Codici di recupero monouso", "One-time recovery codes")}
              </h2>
              <p>
                {t(
                  "Mostrati una volta sola. Conservali offline, separati dal telefono.",
                  "Shown once. Keep offline, separate from your phone.",
                )}
              </p>
              {setup.codes.map((c) => (
                <code key={c}>{c}</code>
              ))}
              <button
                onClick={() =>
                  download(
                    new Blob([setup.codes.join("\n")], { type: "text/plain" }),
                    "bancarella-recovery.txt",
                  )
                }
              >
                {t("Scarica codici", "Download codes")}
              </button>
              {setup.uri ? (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={saved}
                      onChange={(e) => setSaved(e.target.checked)}
                    />{" "}
                    {t("Ho salvato i codici", "I saved the codes")}
                  </label>
                  <label>
                    {t("Codice dall’app", "App code")}
                    <input
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </label>
                  <button
                    onClick={() => run("confirm", { saved })}
                    disabled={!saved || !/^\d{6}$/.test(code)}
                  >
                    {t("Verifica e attiva", "Verify and enable")}
                  </button>
                </>
              ) : null}
              <button
                onClick={() => {
                  setSetup(null);
                  setSaved(false);
                  setCode("");
                }}
              >
                {t("Chiudi", "Close")}
              </button>
            </fieldset>
          ) : (
            <>
              {auth}
              <div className="bc-actions">
                {(info.enabled
                  ? [
                      ["regenerate", "Rigenera codici", "Regenerate codes"],
                      ["disable", "Disattiva 2FA", "Disable 2FA"],
                    ]
                  : [["begin", "Configura 2FA", "Set up 2FA"]]
                ).map(([a, it, en]) => (
                  <button
                    key={a}
                    disabled={busy || !ready}
                    onClick={() => run(a)}
                  >
                    {t(it, en)}
                  </button>
                ))}
                <button disabled={busy || !ready} onClick={() => run("revoke")}>
                  {t("Revoca le altre sessioni", "Revoke other sessions")}
                </button>
              </div>
            </>
          )}
          {!setup&&<fieldset disabled={busy}>
            <legend>{t("Sostituisci PIN o password","Replace PIN or password")}</legend>
            <p>{t("Almeno 15 caratteri. Salvala prima di confermare. Sostituisce il PIN anche dopo un riavvio e chiude tutte le sessioni.","Use at least 15 characters. Save it before confirming. Replaces the PIN across restarts and signs out all sessions.")}</p>
            <label>{t("Nuova password","New password")}<input type="password" autoComplete="new-password" value={password} maxLength={256} onChange={e=>setPassword(e.target.value)}/></label>
            <label>{t("Ripeti password","Repeat password")}<input type="password" autoComplete="new-password" value={repeat} onChange={e=>setRepeat(e.target.value)}/></label>
            <button disabled={!ready||password!==repeat||password.length<15||password.trim()!==password||password===pin} onClick={()=>run("password",{newPassword:password})}>{t("Salva ed esci","Save and sign out")}</button>
          </fieldset>}
          <h2>{t("Sessioni attive", "Active sessions")}</h2>
          {info.sessions.map((s, i) => (
            <p key={i}>
              {s.current
                ? t("Questa sessione", "This session")
                : t("Altra sessione", "Other session")}{" "}
              · {date(s.created)} → {date(s.expires)}
            </p>
          ))}
          <details>
            <summary>{t("Eventi recenti", "Recent events")}</summary>
            {info.events.map((e, i) => (
              <p key={i}>
                {date(e.at)} · {e.kind}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
