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
import {money,component} from "./orderPayment.js";
it("shows a stored line and never infers a missing historical component from sats",()=>{
 const order={paymentMethod:"fiat",items:[{productId:"b"}],paymentDetails:{currency:"EUR",lines:[{productId:"b",amount:250}]}};
 expect(component(order,0,1,"it")).toMatch(/2,50/);
 expect(component(order,"shipping",900,"it")).toBe("Importo non disponibile");
 expect(money(125,"JPY","en")).toContain("125");
 expect(money(125,"KWD","en")).toContain("0.125");
});
