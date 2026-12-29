import { it, expect } from "vitest";
import request from "supertest";
import { mkdtemp, rm, readdir, realpath } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
it("reauthenticates a real Admin download, verifies the upload and never replaces the running DB", async () => {
  const home = await mkdtemp(join(await realpath(tmpdir()), "recovery-http-"));
  try {
    Object.assign(process.env, {
      HOME: home,
      STUDIO_PRICING: "true",
      ADMIN_TOTP_KEY: randomBytes(32).toString("hex"),
      SESSION_SECRET: randomBytes(32).toString("hex"),
    });
    const { app } = await import("../index.js"),
      { db } = await import("../db.js");
    const a = request.agent(app),
      path = "/api/admin/recovery/",
      pin = process.env.ADMIN_PIN;
    const password = randomBytes(24).toString("hex");
    await a
      .post(path + "backup")
      .send({ pin, password })
      .expect(401);
    await a.post("/api/admin/login").send({ pin }).expect(200);
    const {
      body: { csrf },
    } = await a.get("/api/admin/security");
    const post = (action) => a.post(path + action).set("X-BC-CSRF", csrf);
    await post("backup").send({ pin: "wrong", password }).expect(401);
    const { body } = await post("backup")
      .send({ pin, password })
      .expect("Cache-Control", /no-store/)
      .expect(200);
    expect(body.subarray(0, 8).toString()).toBe("BCBAK001");
    const meta = Buffer.from(JSON.stringify({ pin, password })),
      len = Buffer.alloc(4);
    len.writeUInt32BE(meta.length);
    await new Promise((resolve) => setTimeout(resolve, 2010));
    const staged = await post("stage")
      .type("application/octet-stream")
      .send(Buffer.concat([len, meta, body]))
      .expect(200);
    expect(staged.body.stage).toMatch(/^restore-/);
    expect(db.prepare("SELECT hold FROM recovery_state").pluck().get()).toBe(0);
    expect(
      await readdir(join(home, ".bancarella-recovery", staged.body.stage)),
    ).toContain("shop.db");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 20000);
