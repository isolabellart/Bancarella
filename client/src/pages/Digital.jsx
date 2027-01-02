import { acceptHostedURL } from "../store/hosted.js";
import React, { useState, useEffect } from "react";
import api from "../services/api.js";
import QR from "../components/QR.jsx";
import { useStorefrontLanguage } from "../store/storefrontLanguage.jsx";

export default function Digital() {
  const it = useStorefrontLanguage().language === "it",
    path = "/digital";
  const [list, set] = useState(null),
    [invoice, pay] = useState(null),
    [error, fail] = useState(false),
    [busy, wait] = useState(false);
  async function refresh() {
    set((await api.get(path)).data);
  }
  useEffect(() => {
    refresh().catch(() => fail(true));
  }, []);
  useEffect(() => {
    if (!invoice) return;
    let active = true,
      timer;
    async function poll() {
      try {
        const { data } = await api.get(
          "/payments/" + encodeURIComponent(invoice.hash) + "/status",
        );
        if (!active) return;
        if (data.status === "PAID") {
          await refresh();
          pay(null);
          return;
        }
        if (["EXPIRED", "FAILED"].includes(data.status)) {
          fail(true);
          pay(null);
          return;
        }
      } catch {}
      if (active) timer = setTimeout(poll, 7000);
    }
    timer = setTimeout(poll, 5000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [invoice]);
  const attempts=React.useRef(new Map());
  async function buy(asset, email, card) {
    wait(true);
    fail(false);
    try {
      if (card) {
        const key=JSON.stringify([asset.id,asset.sats,asset.minor,email]);
        if (!attempts.current.has(key)) attempts.current.set(key,crypto.randomUUID());
        const {data}=await api.post(path+"/checkout",{asset:asset.id,expected:asset.sats,minor:asset.minor,email,token:attempts.current.get(key)});
        if (!acceptHostedURL(data.url)) throw Error();
        location.assign(data.url);
        return;
      }
      pay(
        (
          await api.post(path + "/invoice", {
            asset: asset.id,
            expected: asset.sats,
            email,
          })
        ).data,
      );
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  async function download(id) {
    try {
      const { data } = await api.post(path + "/token", { id });
      const file = await api.post(path + "/download", data, {
        responseType: "blob",
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file.data);
      a.download = "purchase.bin";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch {
      fail(true);
    }
  }
  return (
    <section className="mx-auto max-w-xl py-10">
      <h1>{it ? "Prodotti digitali" : "Digital products"}</h1>
      <p>
        {it
          ? "Per ritrovare gli acquisti da altri dispositivi, accedi con Nostr prima di pagare. Senza accesso, conserva questa sessione."
          : "To access purchases on another device, sign in with Nostr before paying. Guests must keep this session."}
      </p>
      {error && (
        <p role="alert">
          {it
            ? "Controlla lo stato prima di pagare di nuovo."
            : "Check the status before paying again."}
        </p>
      )}
      {list?.rights.map((a) => (
        <article key={a.orderId} className="my-6 break-all">
          <button onClick={() => download(a.orderId)}>
            {it ? "Scarica" : "Download"} · {a.title} · {a.version}
          </button>
          <p>SHA-256 · {a.hash}</p>
        </article>
      ))}
      {invoice ? (
        <QR value={invoice.request} asLink />
      ) : (
        list?.assets.map((a) => (
          <form
            key={a.id}
            onSubmit={(e) => {
              e.preventDefault();
              buy(a, new FormData(e.target).get("email"), e.nativeEvent.submitter?.value==="card");
            }}
            className="my-6 grid gap-3"
          >
            <h2>
              {a.title} · {a.version}
            </h2>
            {!!a.hasCover&&<img src={"/api/digital/cover/"+encodeURIComponent(a.id)} alt="" className="w-full h-auto"/>}
            {a.description&&<p className="whitespace-pre-wrap">{a.description}</p>}
            <label>
              Email{" "}
              <input
                className="text-black bg-white"
                type="email"
                name="email"
                required
              />
            </label>
            {list.mode!=="fiat"&&<button disabled={busy}>
              {it ? "Paga" : "Pay"} · {a.sats} sats · Lightning
            </button>}
            {a.minor!=null&&<button disabled={busy} value="card">{it?"Paga con carta":"Pay by card"} · {(a.minor/100).toFixed(2)} EUR</button>}
            {list.mode==="fiat"&&a.minor==null&&<p>{it?"Pagamento non disponibile":"Payment unavailable"}</p>}
          </form>
        ))
      )}
    </section>
  );
}
