import React, { useState, useEffect } from "react";
import api from "../services/api.js";
import { useAdminI18n } from "./i18n.jsx";

const date = (n) =>
  new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
export default function Analytics() {
  const { t } = useAdminI18n();
  const [from, start] = useState(date(6)),
    [to, end] = useState(date(0)),
    [data, set] = useState(null),
    [err, error] = useState(false),
    [filter, select] = useState("");
  const path = "/admin/analytics";
  useEffect(() => {
    const c = new AbortController();
    error(false);
    api
      .get(path, { params: { from, to }, signal: c.signal })
      .then((r) => set(r.data))
      .catch(() => {
        if (!c.signal.aborted) error(true);
      });
    return () => c.abort();
  }, [from, to]);
  async function save(enabled, days) {
    try {
      if (
        enabled &&
        !data.policy.enabled &&
        !confirm(
          t(
            "Hai verificato l’informativa privacy e la richiesta di consenso?",
            "Have you reviewed the privacy notice and consent request?",
          ),
        )
      )
        return;
      const { csrf } = (await api.get("/admin/security")).data;
      await api.post(
        path,
        { enabled, days },
        { headers: { "X-BC-CSRF": csrf } },
      );
      set((await api.get(path, { params: { from, to } })).data);
    } catch {
      error(true);
    }
  }
  if (!data)
    return (
      <p>
        {err ? t("Statistiche non disponibili", "Analytics unavailable") : "…"}
      </p>
    );
  const { policy, products, days, pages } = data;
  const max = Math.max(1, ...days.map((r) => r.n));
  return (
    <section className="bc-safe">
      <h1>{t("Statistiche", "Analytics")}</h1>
      <h2>{t("Cosa interessa a chi visita il negozio?","What draws attention in your shop?")}</h2>
      <p>
        {t(
          "Solo nel tuo negozio, dopo il consenso del visitatore. Nessun identificativo persistente. Le visualizzazioni non sono visitatori unici.",
          "Only in your shop, with visitor consent. No persistent ID. Views are not unique visitors.",
        )}
      </p>
      {data.excluded && (
        <p>
          {t(
            "Raccolta esclusa in anteprima.",
            "Collection disabled in preview.",
          )}
        </p>
      )}
      <div className="bc-actions">
        {[1, 7, 30, 90, 365].map((n) => (
          <button
            key={n}
            onClick={() => {
              start(date(n - 1));
              end(date(0));
            }}
          >
            {n === 1 ? t("Oggi", "Today") : n + t(" giorni", " days")}
          </button>
        ))}
      </div>
      <div className="bc-actions">
        <label>
          {t("Dal", "From")} · UTC
          <input
            type="date"
            value={from}
            onChange={(e) => start(e.target.value)}
          />
        </label>
        <label>
          {t("Al", "To")} · UTC
          <input type="date" value={to} onChange={(e) => end(e.target.value)} />
        </label>
      </div>
      {err ? (
        <p role="alert">{t("Controlla le date", "Check dates")}</p>
      ) : (
        <>
          <h2>
            {t("Visualizzazioni", "Views")} ·{" "}
            {pages.reduce((n, r) => n + r.n, 0)}
          </h2>
          <div className="report-cards">
            {[[t("Schede aperte","Product views"),"views"],[t("Ingrandimenti","Zooms"),"zoom"],[t("Aggiunte al carrello","Added to cart"),"additions"]].map(([label,k])=><div key={k}>{label}<strong>{products.reduce((n,r)=>n+r[k],0)}</strong></div>)}
          </div>
          <small>{t("Azioni sui prodotti in classifica. Un’aggiunta al carrello non indica un acquisto.","Actions on ranked products. Adding to the cart does not mean an order was placed.")}</small>
          {!days.length && (
            <p>
              {t(
                "Nessuna visualizzazione misurata nel periodo.",
                "No recorded views for this period.",
              )}
            </p>
          )}
          {data.demo && <p>{t("Campione sintetico · UTC","Synthetic sample · UTC")}</p>}
          {!!days.length && <p>{t("Pagine viste al giorno","Daily page views")} · UTC · {t("Massimo","Maximum")} {max}</p>}
          {days.length>0 && <div style={{display:"flex",gap:1,height:125,alignItems:"end",marginBlock:16}} aria-hidden="true">
            {days.map(r=><div key={r.label} title={r.label+" · "+r.n} style={{flex:1,height:100*r.n/max+"%",background:"#eb8b38",borderRadius:"3px 3px 0 0"}}/>)}
          </div>}
          {!!days.length&&<div style={{display:"flex",justifyContent:"space-between"}}><small>{days[0].label}</small><small>{days.at(-1).label}</small></div>}
          <details><summary>{t("Dettaglio giornaliero, pagine, provenienza e dispositivi","Daily details, pages, sources and devices")}</summary>
          {days.map((r) => (
            <p key={r.label}>
              {r.label} <meter value={r.n} max={max} /> {r.n}
            </p>
          ))}
          {[pages, data.sources, data.devices].map((rows, i) => (
            <p key={i}><b>{[t("Pagine","Pages"),t("Provenienza","Sources"),t("Dispositivi","Devices")][i]}</b> · {rows.map((r) => r.label + " · " + r.n).join(" / ")}</p>
          ))}
          </details>
          <h2>{t("Prodotti più visti", "Most viewed products")}</h2>
          <label>
            {t("Stato", "Status")}
            <select value={filter} onChange={(e) => select(e.target.value)}>
              <option value="">{t("Tutti", "All")}</option>
              {[
                "for_sale",
                "sold",
                "gifted",
                "personal_collection",
                "unclassified",
                "hidden",
              ].map((v) => (
                <option key={v} value={v}>{t(...({for_sale:["In vendita","For sale"],sold:["Venduto","Sold"],gifted:["Regalato","Gifted"],personal_collection:["Collezione personale","Personal collection"],unclassified:["Non classificato","Unclassified"],hidden:["Nascosto","Hidden"]})[v])}</option>
              ))}
            </select>
          </label>
          {!products.some(p=>!filter||(p.hidden?"hidden":p.artworkStatus)===filter)&&<p>{t("Nessun prodotto con questi criteri.","No matching products.")}</p>}
          {products
            .filter(
              (p) =>
                !filter || (p.hidden ? "hidden" : p.artworkStatus) === filter,
            )
            .map((p) => (
              <p key={p.id} className="report-product">
                {p.title && !p.hidden && (
                  <img
                    loading="lazy"
                    alt=""
                    className="inline-block w-14 mr-2"
                    src={"/api/products/" + p.id + "/thumb/0"}
                  />
                )}
                {p.title || t("Rimosso", "Removed")} · {p.views}{" "}
                {t("viste", "views")} · {p.zoom} zoom · {p.additions}{" "}
                {t("aggiunte", "additions")}
              </p>
            ))}
          <a
            download
            href={"/api/admin/analytics?csv=1&from=" + from + "&to=" + to + "&status="+encodeURIComponent(filter)}
          >
            {t("Scarica classifica CSV", "Download ranking CSV")}
          </a>
        </>
      )}
      <details><summary>{t("Raccolta e conservazione dei dati","Collection and retention")}</summary>
      <label>
        <input
          disabled={data.excluded}
          type="checkbox"
          checked={!!policy.enabled}
          onChange={(e) => save(e.target.checked, policy.days)}
        />{" "}
        {t("Attiva statistiche locali", "Enable local analytics")}
      </label>
      <label>
        {t("Conservazione in giorni", "Retention in days")}
        <select
          value={policy.days}
          onChange={(e) => save(!!policy.enabled, Number(e.target.value))}
        >
          {[30, 90, 365, 730].map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
        </select>
      </label>
      </details>
      <Participation />
    </section>
  );
}

function Participation() {
  const { t } = useAdminI18n();
  const [state, set] = useState(null);
  const [failed, fail] = useState(false);
  const [busy, lock] = useState(false);
  const path = "/admin/adoption";
  useEffect(() => {
    api
      .get(path)
      .then(({ data }) => set(data))
      .catch(() => fail(true));
  }, []);
  async function choose(choice) {
    lock(true);
    fail(false);
    try {
      const { csrf } = (await api.get("/admin/security")).data;
      const response = await api.post(
        path,
        { choice },
        { headers: { "X-BC-CSRF": csrf } },
      );
      set(response.data);
    } catch {
      fail(true);
    } finally {
      lock(false);
    }
  }
  const stamp = (ms) => (ms ? new Date(ms).toISOString() : "—");
  return (
    <details>
      <summary>
        {t("Aiuta Bancarella a crescere", "Help Bancarella grow")}
      </summary>
      <p>
        {t(
          "La partecipazione è facoltativa e separata dalle statistiche del negozio. Puoi interromperla in qualsiasi momento.",
          "Participation is voluntary, separate from shop analytics. Stop at any time.",
        )}
      </p>
      <p>
        {t(
          "Il progetto riceverebbe un identificativo casuale, edizione, versione, evento, protocollo, minuto UTC e firma. Nessun dato su clienti, ordini o pagamenti. Il server di destinazione vede temporaneamente l’indirizzo IP.",
          "The project would receive a random ID, edition, version, event, protocol, UTC minute and signature. No customer, order or payment details. The receiving server temporarily sees the IP address.",
        )}
      </p>
      {state && (
        <>
          {!state.available && (
            <p>
              {t(
                "Invio disabilitato in questa versione. Nessuna destinazione attiva.",
                "Sending disabled in this build. No active destination.",
              )}
            </p>
          )}
          <p>
            {t("Consenso", "Consent")} · {stamp(state.consentAt)}
            <br />
            {t("Ultimo invio", "Last sent")} · {stamp(state.lastSent)}
          </p>
          <label>
            <input
              type="checkbox"
              checked={state.active}
              disabled={busy || (!state.active && !state.available)}
              onChange={(e) => choose(e.target.checked ? "consent" : "stop")}
            />{" "}
            {t(
              "Partecipa alle statistiche di adozione",
              "Share adoption statistics",
            )}
          </label>
          {state.mayDelete && (
            <button
              disabled={busy || !state.available}
              onClick={() => choose("delete")}
            >
              {t("Richiedi cancellazione", "Request deletion")}
            </button>
          )}
        </>
      )}
      {failed && (
        <p role="alert">
          {t("Operazione non confermata", "Action not confirmed")}
        </p>
      )}
    </details>
  );
}
