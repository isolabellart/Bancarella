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
