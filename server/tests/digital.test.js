import { it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { freshDb } from "./helpers.js";
import { registerDigital } from "../digital.js";
it("issues a shipping-free digital invoice and gates each download on the paid order and original buyer", async () => {
  const { db, Orders } = await freshDb();
  const app = express();
  app.use(express.json(), (req, res, next) => {
    req.session = {
      cid: req.get("x-buyer") || "guest",
      admin: req.get("x-admin") === "1",
    };
    next();
  });
  registerDigital(app, db, { csrf: (_req, _res, next) => next() }, Orders, {
    enabled: true,
    invoice: async (sats) => ({
      paymentHash: randomUUID(),
      paymentRequest: "fixture",
      satoshis: sats,
    }),
  });
  const file = Buffer.from("synthetic private file");
  const {
    body: { id: asset },
  } = await request(app)
    .post("/api/admin/digital")
    .set("x-admin", "1")
    .query({ title: "File", version: "1", price: 100 })
    .type("application/octet-stream")
    .send(file)
    .expect(200);
  const admin = route => request(app).post("/api/admin/digital"+route).set("x-admin","1");
  const upload = (title,version) => admin("").query({title,version,price:300}).type("application/octet-stream").send(file);
  const duplicate=await upload("File","1").expect(409);
  expect(duplicate.body.code).toBe("DUPLICATE_VERSION");
  const second=(await upload("Second","1").expect(200)).body.id;
  const list=()=>request(app).get("/api/admin/digital").set("x-admin","1");
  expect((await list()).body.assets.map(a=>a.id).sort()).toEqual([asset,second].sort());
  await admin("/manage").send({id:second,action:"edit",title:"Updated",version:"2",sats:400}).expect(200);
  await admin("/availability").send({id:second,active:true}).expect(200);
  await admin("/manage").send({id:second,action:"delete"}).expect(409);
  await admin("/manage").send({id:second,action:"archive"}).expect(200);
  expect((await list()).body.assets.find(a=>a.id===second)).toMatchObject({state:"archived",title:"Updated",sats:400});
  await admin("/manage").send({id:second,action:"delete"}).expect(200);
  expect((await list()).body.assets.map(a=>a.id)).toEqual([asset]);
  expect((await request(app).get("/api/digital")).body.assets).toHaveLength(0);
  await request(app).post("/api/admin/digital/availability").set("x-admin","1").send({id:asset,active:true}).expect(200);
  expect((await request(app).get("/api/digital")).body.assets).toHaveLength(1);
  await request(app).post("/api/admin/digital").set("x-admin","1").query({title:"Fail",version:"../file",price:1}).type("application/octet-stream").send(file).expect(400);
  await request(app).post("/api/admin/digital").set("x-admin","1").query({title:"Fail",version:"1",price:1}).type("application/octet-stream").send(Buffer.alloc(8388609)).expect(413);
  const post = (route, body, buyer = "guest") =>
    request(app)
      .post("/api/digital/" + route)
      .set("Sec-Fetch-Site", "same-origin")
      .set("x-buyer", buyer)
      .send(body);
  const purchase = { asset, email: "buyer@example.invalid", expected: 100 };
  await post("invoice", { ...purchase, email: "" }).expect(400);
  await post("invoice", { ...purchase, expected: 1 }).expect(409);
  const {
    body: { id, hash },
  } = await post("invoice", purchase).expect(200);
  expect(Orders.get(id).shippingSats).toBe(0);
  await post("token", { id }).expect(404);
  Orders.markPaidByHash(hash);
  Orders.markPaidByHash(hash);
  await post("token", { id }, "other").expect(404);
  await request(app).post("/api/admin/digital/availability").set("x-admin","1").send({id:asset,active:false}).expect(200);
  await admin("/manage").send({id:asset,action:"delete"}).expect(409);
  await admin("/manage").send({id:asset,action:"edit",title:"Other",version:"1",sats:100}).expect(409);
  await admin("/manage").send({id:asset,action:"archive"}).expect(200);
  await post("invoice",purchase).expect(409);
  const { body } = await post("token", { id }).expect(200);
  await post("download", body, "other").expect(404);
  const response = await post("download", body).expect(200);
  expect(response.body).toEqual(file);
  await post("download", body).expect(404);
  await post("token", { id }).expect(200);
  expect(
    db.prepare("SELECT downloads FROM digital_purchases").pluck().get(),
  ).toBe(1);
});

it("keeps the catalog and converted cover private until both publication controls are active", async()=>{
 const {db,Orders}=await freshDb(), app=express();
 app.use(express.json(),(req,res,next)=>{req.session={cid:"synthetic",admin:req.get("x-admin")==="1"};next()});
 registerDigital(app,db,{csrf:(_req,_res,next)=>next()},Orders,{enabled:false});
 const admin="/api/admin/digital",pub="/api/digital";
 const page={sales:true,menu:true,footer:false};
 expect((await request(app).get(admin).set("x-admin","1").expect(200)).body.visibility).toEqual({sales:0,menu:0,footer:0});
 await request(app).post(admin+"/page").send(page).expect(401);
 const image=await (await import("sharp")).default({create:{width:4,height:3,channels:3,background:"red"}}).png().toBuffer();
 const meta=Buffer.from(JSON.stringify({title:"My work",description:"Description",version:"1",price:"1000",cover:image.length}));
 const length=Buffer.alloc(4);length.writeUInt32BE(meta.length);
 const upload=await request(app).post(admin).set("x-admin","1").set("X-BC-Digital","1").type("application/octet-stream")
   .send(Buffer.concat([length,meta,image,Buffer.from("asset")])).expect(200);
 const id=upload.body.id;
 await request(app).get(admin+"/cover/"+id).set("x-admin","1").expect("Content-Type",/webp/).expect(200);
 await request(app).get(pub+"/cover/"+id).expect(404);
 const saved=await request(app).post(admin+"/page").set("x-admin","1").send(page).expect(200);
 expect(saved.body).toEqual({enabled:true,menu:true,footer:false});
 expect((await request(app).get(pub)).body.assets).toHaveLength(0);
 await request(app).post(admin+"/availability").set("x-admin","1").send({id,active:true}).expect(200);
 await request(app).get(pub+"/cover/"+id).expect(200);
 expect((await request(app).get(pub)).body.assets[0]).toMatchObject({description:"Description",bytes:5,hasCover:1});
 await request(app).post(admin+"/page").set("x-admin","1").send({...page,sales:false}).expect(200);
 await request(app).get(pub+"/cover/"+id).expect(404);
});
