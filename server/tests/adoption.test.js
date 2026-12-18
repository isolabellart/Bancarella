import Database from "better-sqlite3";
import { it, expect } from "vitest";
import { createPublicKey, verify } from "node:crypto";
import { adoption } from "../adoption.js";
it("opts in explicitly, throttles, backs off, revokes locally and confirms remote deletion", async () => {
  const db = new Database(":memory:");
  let now = Date.now(),
    available = true;
  const events = [];
  const a = adoption(db, {
    clock: () => now,
    send: async ({ signed, signature }) => {
      const payload = JSON.parse(signed);
      expect(Object.keys(payload)).toEqual([
        "protocol",
        "id",
        "edition",
        "version",
        "event",
        "epoch",
      ]);
      const key = createPublicKey({
        key: { kty: "OKP", crv: "Ed25519", x: payload.id },
        format: "jwk",
      });
      expect(
        verify(
          null,
          Buffer.from(signed),
          key,
          Buffer.from(signature, "base64url"),
        ),
      ).toBe(true);
      events.push(payload.event);
      return available;
    },
  });
  expect(await a.tick()).toBe(false);
  expect(events).toHaveLength(0);
  a.enable();
  await Promise.all([a.tick(), a.tick()]);
  await a.tick();
  expect(events).toEqual(["register"]);
  now += 90000001;
  available = false;
  await a.tick();
  await a.tick();
  expect(events).toEqual(["register", "heartbeat"]);
  a.stop();
  now += 90000001;
  await a.tick();
  await a.tick(true);
  expect(a.status().mayDelete).toBe(true);
  available = true;
  expect(await a.tick(true)).toBe(true);
  expect(events).toEqual(["register", "heartbeat", "delete", "delete"]);
  expect(a.status().mayDelete).toBe(false);
  db.close();
});

it("keeps the transport off by default, even with an authenticated admin", async () => {
  const { adoptionRoutes } = await import("../adoption.js");
  const { default: express } = await import("express");
  const { default: request } = await import("supertest");
  const db = new Database(":memory:");
  const app = express();
  app.use(express.json(), (req, res, next) => {
    req.session = { admin: req.get("X-Test") === "yes" };
    next();
  });
  const path = "/api/admin/adoption";
  adoptionRoutes(app, db, { csrf: (req, res, next) => next() });
  await request(app).get(path).expect(401);
  const { body } = await request(app)
    .get(path)
    .set("X-Test", "yes")
    .expect(200);
  expect(body).toMatchObject({
    available: false,
    active: false,
    consentAt: null,
  });
  await request(app)
    .post(path)
    .set("X-Test", "yes")
    .send({ choice: "consent" })
    .expect(503);
  expect(
    db.prepare("SELECT publicId FROM adoption_consent").pluck().get(),
  ).toBeNull();
  db.close();
});
