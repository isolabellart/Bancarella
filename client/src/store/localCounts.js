let allowed = false;
export function permission(value) {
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
    !globalThis.crypto?.randomUUID
  )
    return;
  try {
    fetch("/api/local-count", {
      method: "POST",
      mode: "same-origin",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        page,
        kind,
        product,
        source,
        nonce: crypto.randomUUID(),
        consent: true,
      }),
    }).catch(() => {});
  } catch {}
}
