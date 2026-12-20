import React, { useEffect, useState } from "react";
import api from "../services/api.js";
import { useAdminI18n } from "./i18n.jsx";

export default function Digital() {
  const { t } = useAdminI18n(),
    [state, set] = useState(null),
    [notice, say] = useState(""),
    [busy, wait] = useState(false);
  const path = "/admin/digital";
  async function refresh() {
    set((await api.get(path)).data);
  }
  useEffect(() => {
    refresh().catch(() => say(t("Accesso richiesto", "Sign in required")));
  }, []);
  async function save(form, item) {
    // Disabled fields are omitted from FormData. Capture before the CSRF round-trip.
    if (busy) return;
    const upload = form ? Object.fromEntries(new FormData(form)) : null;
    wait(true);
    say("");
    try {
      const { csrf } = (await api.get("/admin/security")).data;
      const headers = { "X-BC-CSRF": csrf };
      if (item)
        await api.post(
          path + "/availability",
          { id: item.id, active: !item.active },
          { headers },
        );
      else {
        const { title, price, version, file } = upload;
        if (!file?.size || file.size > 8388608) throw Error();
        await api.post(path, file, {
          params: { title, price, version },
          headers: { ...headers, "Content-Type": "application/octet-stream" },
        });
        form.reset();
      }
      await refresh();
      say(t("Salvato", "Saved"));
    } catch {
      say(
        t(
          "Verifica file, versione e prezzo.",
          "Check file, version and price.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <section className="bc-safe">
      <h1>{t("Prodotti digitali", "Digital products")}</h1>
      <p>{t("File fino a 8 MiB. Vendita con Lightning, senza spedizione. Le nuove versioni vengono salvate come bozze.","Files up to 8 MiB. Lightning checkout without shipping. New versions start as drafts.")}</p>
      {state?.enabled&&<p>{t("Dopo l’attivazione il file appare in Prodotti digitali, nel piè di pagina della vetrina.","Once activated, your file appears under Digital products in the shop footer.")}</p>}
      <p role="status">{notice}</p>
      {!state?.enabled && (
        <p>
          {t(
            "Vendita disattivata sul server. Puoi preparare i file.",
            "Sales are disabled on this server. You can prepare files.",
          )}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(e.currentTarget);
        }}
      >
        <fieldset disabled={busy}>
          <label>
            {t("Titolo", "Title")}
            <input name="title" maxLength="100" required />
          </label>
          <label>
            {t("Versione", "Version")}
            <input name="version" required />
          </label>
          <label>
            {t("Prezzo in sats", "Price in sats")}
            <input name="price" type="number" min="1" required />
          </label>
          <label>
            File · 8 MiB
            <input name="file" type="file" required />
          </label>
          <button>{t("Salva versione", "Save version")}</button>
        </fieldset>
      </form>
      {state?.assets.map((a) => (
        <details key={a.id}>
          <summary>
            {a.active?t("Attivo","Active"):t("Bozza o ritirato","Draft or withdrawn")} · {a.title} · {a.version} · {a.sats} sats
          </summary>
          <p>
            {a.bytes} B · SHA-256 {a.hash}
          </p>
          <button disabled={busy} onClick={() => save(null, a)}>
            {a.active ? t("Ritira", "Withdraw") : t("Attiva", "Activate")}
          </button>
        </details>
      ))}
    </section>
  );
}
