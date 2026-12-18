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
