import request from "supertest";
import {expect,it,vi} from "vitest";

const ledger = vi.hoisted(()=>({ln:vi.fn(),chain:vi.fn()}));
vi.mock("../pay.js",async load=>({...await load(),PAYMENT_PROVIDER:"lnurl",ONCHAIN_PROVIDER:"xpub",
  ensureBtcWalletId:async()=>"",createInvoiceSats:ledger.ln,createOnchainPaymentForOrder:ledger.chain}));

it("indexes shipping independently, requires accepted shipping totals and keeps invoices frozen",async()=>{
  process.env.STUDIO_PRICING="true";
  const {app}=await import("../index.js");
  const {Products,Orders,Pricing,Settings}=await import("../db.js");
  const agent=request.agent(app),admin=request.agent(app);
  const path="/api/admin/valuation/shipping";
  const zones=[{id:"domestic",name:"Italy",countries:["IT"],priceSats:20000},{id:"all",name:"Worldwide",countries:["ALL"],priceSats:40000}];
  Settings.setAll({shippingZones:zones});
  const a=Products.create({title:"A",images:[],priceSats:100000});
  const b=Products.create({title:"B",images:[],priceSats:100000,shippingZoneOverrides:[{id:"domestic",priceSats:10000}]});
  await agent.get(path).expect(401);
  await agent.put(path).send({}).expect(401);
  await agent.post(path+"/convert").send({}).expect(401);
  await admin.post("/api/admin/login").send({pin:process.env.ADMIN_PIN}).expect(200);
  let {body:s}=await admin.get(path).expect(200);
  expect(s.enabled).toBe(false);
  ({body:s}=await admin.put(path).send({enabled:true,revision:s.revision}).expect(200));
  expect(Pricing.snapshot().config.enabled).toBe(false);
  expect(s.latest.rate).toBe("78000");
  expect(Settings.getAll().shippingZones).toEqual(zones);
  const requestRows=s.rows.map(r=>({...r,mode:"dynamic",amount:r.productId?"0":r.zoneId==="domestic"?"20":"35",
    priceSats:r.productId?0:r.zoneId==="domestic"?26000:45000}));
  const body={rows:requestRows,confirm:true,revision:s.revision,rate:s.latest.rate};
  await admin.post(path+"/convert").send({...body,rows:[{...requestRows[0],priceSats:1}]}).expect(409);
  expect(Settings.getAll().shippingZones).toEqual(zones);
  ({body:s}=await admin.post(path+"/convert").send(body).expect(200));
  expect(s.active).toBe(3);
  expect(Products.get(b.id).shippingZoneOverrides[0].priceSats).toBe(0);
  expect(Products.get(a.id).priceSats).toBe(100000);
  await admin.put("/api/admin/settings").send({shippingZones:zones}).expect(409);
  await admin.put("/api/admin/products/"+b.id).send({shippingZoneOverrides:[]}).expect(409);
  await admin.put(path).send({enabled:false,revision:s.revision}).expect(409);
  const currency=Pricing.snapshot();
  await admin.put("/api/admin/valuation").send({revision:currency.revision,config:{...currency.config,currency:"USD"}}).expect(409);
  for(const url of ["/api/products","/api/products/"+b.id,"/api/public-settings"]){
    const {text}=await agent.get(url).expect(200);
    expect(text).not.toMatch(/"shippingValuationActive"|"shipping_valuation"|"amount":"20"|"rate":"78000"/);
  }
  const customer={name:"Test",surname:"Test",city:"Test",address:"Test 1",postalCode:"12345",
    province:"GE",country:"IT",contactPhone:"12345678",contactEmail:"test@example.invalid"};
  const buy=(paymentMethod,expectedShippingSats)=>agent.post("/api/checkout/create-invoice").send({
    customer,items:[{productId:a.id,qty:1,expectedPriceSats:100000},{productId:b.id,qty:1,expectedPriceSats:100000}],
    paymentMethod,expectedShippingSats});
  expect((await buy("lightning",20000).expect(409)).body).toEqual({error:"SHIPPING_CHANGED",shippingSats:26000});
  await buy("onchain").expect(409);
  expect(ledger.ln).not.toHaveBeenCalled();expect(ledger.chain).not.toHaveBeenCalled();
  ledger.ln.mockImplementationOnce(async ({amount})=>{
    expect(amount).toBe(226000);return {paymentHash:"shipping-lock",paymentRequest:"synthetic"};
  });
  ledger.chain.mockImplementationOnce(async ({amountSats})=>{
    expect(amountSats).toBe(226000);return {onchainId:"test",onchainAmountSats:amountSats,onchainAddress:"simulated"};
  });
  const ln=await buy("lightning",26000).expect(200);
  const chain=await buy("onchain",26000).expect(200);
  const backup=s.backups[0].id;
  ({body:s}=await admin.post(path+"/restore").send({id:backup,confirm:true}).expect(200));
  expect(s.active).toBe(0);
  expect(Settings.getAll().shippingZones).toEqual(zones);
  expect(Products.get(b.id).shippingZoneOverrides[0].priceSats).toBe(10000);
  for(const order of [ln,chain]){
    const saved=Orders.get(order.body.orderId);
    expect(saved.shippingSats).toBe(26000);
    expect(saved.totalSats).toBe(226000);
  }
});
