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
  return money(minor,currency,language);
}
export function money(minor,currency,language="en"){
  if(Number.isSafeInteger(minor)&&minor>=0&&/^[A-Z]{3}$/.test(currency||"")){
    try{return new Intl.NumberFormat(language,{style:"currency",currency}).format(minor / 10**new Intl.NumberFormat(language,{style:"currency",currency}).resolvedOptions().maximumFractionDigits)}catch{}
  }
  return language==="it"?"Importo non disponibile":"Amount unavailable";
}

export function component(order,key,sats,language="en"){
 if(!nonBitcoin(order))return formatSats(sats)+" sats";
 const d=order.paymentDetails;
 const amount=typeof key==="number"?d?.lines?.find(l=>l.productId===order.items[key]?.productId)?.amount:d?.[key];
 return money(amount,d?.currency,language);
}
