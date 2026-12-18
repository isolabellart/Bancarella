import { it, expect } from "vitest";
import request from "supertest";
import { makePinHash } from "../admin-security.js";

it("requires a fresh factor to redirect tips and throttles a hashed password", async () => {
  const pin = "synthetic test passphrase";
  process.env.ADMIN_PIN_HASH = await makePinHash(pin);
  const { app } = await import("../index.js");
  const a = request.agent(app),
    login = "/api/admin/login";
  await a.post(login).send({ pin: process.env.ADMIN_PIN }).expect(401);
  await a.post(login).send({ pin }).expect(200);
  const {
    body: { csrf },
  } = await a.get("/api/admin/security").expect(200);
  const path = "/api/admin/settings",
    change = { lightningAddress: "fixture@example.invalid" };
  await a.put(path).send(change).expect(403);
  await a
    .put(path)
    .set("X-BC-CSRF", csrf)
    .send({ ...change, pin: "wrong" })
    .expect(401);
  const r = await a
    .put(path)
    .set("X-BC-CSRF", csrf)
    .send({ ...change, pin })
    .expect(200);
  expect(r.text.includes(pin)).toBe(false);
  expect(r.body.lightningAddress).toBe(change.lightningAddress);
  await a.post("/api/admin/logout").send({}).expect(200);
  for (let i = 0; i < 4; i++)
    await a.post(login).send({ pin: "wrong" }).expect(401);
  await a.post(login).send({ pin }).expect(429);
}, 15000);
