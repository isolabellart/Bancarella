import {it,expect} from "vitest";
import {externalPaymentSummary} from "../payment-display.js";
it("never presents the sats reference as the amount received for non-Bitcoin payment",()=>{
 const order={paymentMethod:"stripe-test",totalSats:15000,paymentDetails:{method:"Stripe · Test",minor:1170,currency:"EUR"}};
 expect(externalPaymentSummary(order)).toBe("Stripe · Test · 11.70 EUR");
 expect(externalPaymentSummary({paymentMethod:"fiat",totalSats:15000})).toContain("Amount unavailable");
 expect(externalPaymentSummary({paymentMethod:"lightning"})).toBeNull();
});
