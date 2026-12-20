import {expect,it} from "vitest";
import {paymentTotal,methodLabel,nonBitcoin} from "./orderPayment.js";
it("uses immutable provider total and does not represent fiat as BTC",()=>{
 const o={paymentMethod:"fiat",totalSats:15000,paymentDetails:{method:"Fiat · Studio",minor:1170,currency:"EUR"}};
 expect(paymentTotal(o,"it")).toMatch(/11,70/);
 expect(methodLabel(o)).toBe("Fiat · Studio");
 expect(nonBitcoin(o)).toBe(true);
 expect(paymentTotal({...o,paymentDetails:null})).toBe("Amount unavailable");
 expect(paymentTotal({paymentMethod:"lightning",totalSats:15000})).toMatch(/sats/);
});
