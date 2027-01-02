import { it, expect } from "vitest";
import express from "express";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { analytics } from "../analytics.js";
import { securityTables } from "../admin-security.js";
import { freshDb } from "./helpers.js";

it("ingests only allowed events, deduplicates bursts and drops old data without touching orders", async () => {
  const { db, Products } = await freshDb();
  securityTables(db);
  const p = Products.create({
    title: "=synthetic",
    images: [],
    priceSats: 100,
  });
  const hidden = Products.create({
    title: "private",
    hidden: true,
    images: [],
    priceSats: 100,
  });
  Products.update(hidden.id, { hidden: true });
  const app = express();
  app.use(express.json(), (req, res, next) => {
    req.session = { admin: req.get("x-fixture") === "yes" };
    next();
  });
  const auth = (_req, _res, next) => next();
  let now = Date.now();
  const stats = analytics(
    app,
    db,
    { csrf: auth, stepUp: () => auth },
    { clock: () => now },
  );
  const path = "/api/admin/analytics";
  const query = () => request(app).get(path).set("x-fixture", "yes");
  const event = {
    page: "product",
    product: p.id,
    kind: "page",
    source: "social",
    consent: true,
    nonce: randomUUID(),
  };
  const send = (change = {}, headers = {}) =>
    request(app)
      .post("/api/local-count")
      .set("Sec-Fetch-Site", "same-origin")
      .set("User-Agent", "Mobile")
      .set(headers)
      .send({ ...event, nonce: randomUUID(), ...change })
      .expect(204);
  await request(app).get(path).expect(401);
  await send();
  await request(app)
    .post(path)
    .set("x-fixture", "yes")
    .send({ enabled: true, days: 30 })
    .expect(200);
  await send({ consent: false });
  await send({ product: hidden.id });
  await send({}, { "x-fixture": "yes" });
  await send({}, { "User-Agent": "crawler" });
  await send({}, { "Sec-GPC": "1" });
  await send({}, { DNT: "1" });
  await send({ source: "https://privacy.invalid/?secret" });
  await send(event);
  await send(event);
  await send({ kind: "zoom" });
  await send({ kind: "add" });
  const report = (await query()).body;
  expect(report.products).toMatchObject([{ views: 1, zoom: 1, additions: 1 }]);
  expect((await query().query({ csv: 1 })).text).toContain("'=synthetic");
  expect(
    JSON.stringify(db.prepare("SELECT * FROM analytics_daily").all()),
  ).not.toMatch(/privacy|secret|synthetic|Mobile/);
  now += 31 * 86400000;
  stats.prune();
  expect(db.prepare("SELECT count(*) FROM analytics_daily").pluck().get()).toBe(
    0,
  );
  expect(Products.get(p.id)).toBeTruthy();
});

it("isolates aggregate mode from cookies, referrers, personal fields and error details",async()=>{
 const {db}=await freshDb();
 securityTables(db);
 const app=express();
 app.use(express.json(),(req,res,next)=>{req.session={admin:req.get("x-admin")==="1"};next()});
 const auth=(_req,_res,next)=>next();
 const stats=analytics(app,db,{csrf:auth,stepUp:()=>auth},{aggregate:true});
 const admin="/api/admin/analytics";
 await request(app).post(admin).set("x-admin","1").send({enabled:true,days:30}).expect(200);
 const post=(headers={},fields={})=>request(app).post("/api/local-count").set("Sec-Fetch-Site","same-origin")
   .set("User-Agent","Android").set(headers).send({page:"home",kind:"page",source:"unknown",...fields}).expect(204);
 for(const headers of [{DNT:"1"},{"Sec-GPC":"1"},{"x-admin":"1"},{Cookie:"a=b"},{Referer:"https://site.invalid"},{Authorization:"test"}])await post(headers);
 await post({},{nonce:randomUUID()});
 await post();stats.flush();
 expect(db.prepare("SELECT sum(n) FROM analytics_daily").pluck().get()).toBe(1);
 db.exec("CREATE TRIGGER blocked BEFORE INSERT ON analytics_daily BEGIN SELECT RAISE(ABORT,'private-error'); END");
 await post();stats.flush();
 const result=await request(app).get(admin).set("x-admin","1").expect(200);
 expect(result.body.diagnostics).toEqual({failedBatches:1,lostEvents:1});
 expect(result.text).not.toContain("private-error");
});
