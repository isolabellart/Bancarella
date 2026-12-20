// Format an authoritative, stored provider quote. Never recalculate a historical
// payment using the current exchange rate or treat its sats reference as BTC paid.
export function externalPaymentSummary(order) {
  if (!order || ["lightning","onchain"].includes(order.paymentMethod || "lightning")) return null;
  const {method,minor,currency}=order.paymentDetails || {};
  const amount=Number.isSafeInteger(minor)&&minor>0&&/^[A-Z]{3}$/.test(currency||"")
    ? (minor/100).toFixed(2)+" "+currency : "Amount unavailable";
  return (method||order.paymentMethod)+" · "+amount;
}
