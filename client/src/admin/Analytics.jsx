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
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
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
          {!days.length && (
            <p>
              {t(
                "Nessuna visita misurata nel periodo.",
                "No recorded views for this period.",
              )}
            </p>
          )}
          {days.map((r) => (
            <p key={r.label}>
              {r.label} <meter value={r.n} max={max} /> {r.n}
            </p>
          ))}
          {[pages, data.sources, data.devices].map((rows, i) => (
            <p key={i}>{rows.map((r) => r.label + " · " + r.n).join(" / ")}</p>
          ))}
          <h2>{t("Prodotti", "Products")}</h2>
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
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          {products
            .filter(
              (p) =>
                !filter || (p.hidden ? "hidden" : p.artworkStatus) === filter,
            )
            .map((p) => (
              <p key={p.id}>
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
            href={"/api/admin/analytics?csv=1&from=" + from + "&to=" + to}
          >
            {t("Scarica classifica CSV", "Download ranking CSV")}
          </a>
        </>
      )}
    </section>
  );
}
