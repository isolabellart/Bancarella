import { formatSats } from "./format.js";

// The sats amount on a non-Bitcoin order is a quote/reference, not money received.
export const nonBitcoin = order => !!order && !["lightning","onchain"].includes(order.paymentMethod || "lightning");
export function methodLabel(order, language="en") {
  const method=order?.paymentMethod || "lightning";
  return order?.paymentDetails?.method || (method==="onchain"?"Bitcoin · on-chain":method==="lightning"?"Bitcoin · Lightning":method);
}
export function paymentTotal(order, language="en") {
  if(!nonBitcoin(order))return formatSats(order?.totalSats)+" sats";
  const {minor,currency}=order.paymentDetails||{};
  if(Number.isSafeInteger(minor)&&minor>0&&/^[A-Z]{3}$/.test(currency||"")){
    try{return new Intl.NumberFormat(language,{style:"currency",currency}).format(minor/100)}catch{}
  }
  return language==="it"?"Importo non disponibile":"Amount unavailable";
}
