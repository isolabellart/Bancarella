import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useStorefrontLanguage } from "../store/storefrontLanguage.jsx";
import { localCount, permission } from "../store/localCounts.js";

function source() {
  try {
    const host = new URL(document.referrer).hostname;
    if (host === location.hostname) return "internal";
    if (/(^|\.)(google\.(it|com)|bing\.com|duckduckgo\.com)$/.test(host))
      return "search";
    if (/(^|\.)(primal\.net|njump\.me)$/.test(host)) return "nostr";
    if (/(^|\.)(x\.com|t\.co|cara\.app|instagram\.com)$/.test(host))
      return "social";
  } catch {}
  return "unknown";
}
export default function LocalConsent({automatic=false}) {
  const { language } = useStorefrontLanguage(),
    it = language === "it";
  const { pathname } = useLocation(),
    last = useRef(null);
  const [choice, choose] = useState(null);
  useEffect(() => {
    permission(automatic || choice,automatic);
    if ((automatic || choice) && last.current !== pathname) {
      const m = pathname.match(/^\/product\/([\w-]{1,80})$/);
      if (
        m ||
        /^\/(gallery|cart|checkout|about|commissions)?$/.test(pathname)
      ) {
        localCount(
          m ? "product" : pathname.slice(1) || "home",
          "page",
          m?.[1] || "",
          last.current ? "internal" : source(),
        );
        last.current = pathname;
      }
    }
    return () => permission(false);
  }, [automatic, choice, pathname]);
  if (automatic || navigator.globalPrivacyControl || navigator.doNotTrack === "1")
    return null;
  return (
    <aside className="container mx-auto p-4 text-sm">
      {choice === null ? (
        <>
          <p>
            {it
              ? "Consenti a questo negozio di contare pagine, opere, zoom e aggiunte al carrello, con categoria di provenienza e dispositivo? Solo statistiche locali per questa apertura."
              : "Allow this shop to count pages, products, zoom and cart additions by source and device category? Local statistics only for this visit."}
          </p>
          <button className="p-3 underline" onClick={() => choose(true)}>
            {it ? "Consento" : "Allow"}
          </button>
          <button className="p-3 underline" onClick={() => choose(false)}>
            {it ? "Rifiuto" : "Decline"}
          </button>
        </>
      ) : (
        <button
          className="underline"
          onClick={() => {
            permission(false);
            choose(null);
          }}
        >
          {choice
            ? it
              ? "Revoca consenso statistiche"
              : "Withdraw analytics consent"
            : it
              ? "Preferenze statistiche"
              : "Analytics preferences"}
        </button>
      )}
    </aside>
  );
}
