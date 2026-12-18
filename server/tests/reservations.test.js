import {it,expect} from "vitest";
import {freshDb} from "./helpers.js";

it("reserves across providers and quarantines a second confirmed receipt without allocating twice",async()=>{
  const {Products,Orders}=await freshDb();
  const p=Products.create({title:"Unique",images:[],priceSats:500,isUnique:true});
  const payload={items:[{productId:p.id,qty:1}],subtotalSats:500,shippingSats:0,totalSats:500};
  const a=Orders.reserve({...payload,paymentMethod:"onchain",onchainProvider:"xpub",onchainAddress:"synthetic",onchainId:"chain"});
  expect(()=>Orders.reserve({...payload,paymentMethod:"lightning"})).toThrow("STOCK_RESERVED");
  Orders.finishPending(a.id,"EXPIRED");
  expect(Orders.lateOnchain(0)[0].id).toBe(a.id);
  const b=Orders.reserve({...payload,paymentHash:"ln"});
  expect(Orders.markPaidBySwapId("chain")).toMatchObject({status:"PAYMENT_REVIEW",__justPaid:false});
  expect(Orders.markPaidByHash("ln").__justPaid).toBe(true);
  expect(Orders.markPaidBySwapId("chain").status).toBe("PAYMENT_REVIEW");
  expect(Products.get(p.id).artworkStatus).toBe("sold");
  expect(Orders.get(b.id).status).toBe("PAID");
  expect(()=>Orders.setStatus(a.id,"SHIPPED")).toThrow();
});
