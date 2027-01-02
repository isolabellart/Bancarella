let allowed = false;
let aggregate = false;
export function permission(value, automatic = false) {
  aggregate = automatic === true;
  allowed = value === true;
}
export function localCount(
  page,
  kind = "page",
  product = "",
  source = "internal",
) {
  if (
    !allowed ||
    navigator.globalPrivacyControl ||
    navigator.doNotTrack === "1" ||
    (!aggregate && !globalThis.crypto?.randomUUID)
  )
    return;
  try {
    fetch("/api/local-count", {
      method: "POST",
      mode: "same-origin",
      credentials: aggregate ? "omit" : "same-origin",
      cache:"no-store",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        page,
        kind,
        product,
        source,
        ...(aggregate ? {} : {nonce: crypto.randomUUID(), consent:true}),
      }),
    }).catch(() => {});
  } catch {}
}
