import {createContext, useEffect, useRef, useState} from "react";

export const ReleaseOffer = createContext(null);
const preference = "bc-hide-release-offer";

// Keep a verified notice only for this authenticated dashboard. Never persist a URL.
export function useReleaseOffer() {
  const [offer, show] = useState(null);
  const generation = useRef(0);
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(preference) === "1"; } catch { return false; }
  });
  function hide(value) {
    setHidden(value);
    try {
      if (value) localStorage.setItem(preference, "1");
      else localStorage.removeItem(preference);
    } catch {}
  }
  function clear() {
    generation.current++;
    show(null);
  }
  function begin() {
    clear();
    const ticket = generation.current;
    return candidate => {
      if (generation.current !== ticket || navigator.onLine === false ||
          !Number.isSafeInteger(candidate?.expires) || candidate.expires <= Date.now()) return;
      try {
        const url = new URL(candidate.url);
        if (url.protocol === "https:" && candidate.url === url.origin + "/bancarella-plus")
          show({url: candidate.url, expires: candidate.expires});
      } catch {}
    };
  }
  useEffect(() => {
    window.addEventListener("offline", clear);
    return () => { window.removeEventListener("offline", clear); generation.current++; };
  }, []);
  useEffect(() => {
    if (!offer) return;
    const expire = () => { if (Date.now() >= offer.expires) clear(); };
    let timer;
    function schedule() {
      const left = offer.expires - Date.now();
      if (left <= 0) clear();
      else timer = setTimeout(schedule, Math.min(left, 2147483647));
    }
    schedule();
    document.addEventListener("visibilitychange", expire);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", expire); };
  }, [offer]);
  return {offer: offer?.expires > Date.now() ? offer : null, hidden, hide, begin, clear};
}
