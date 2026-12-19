import { it, expect, vi } from "vitest";
import request from "supertest";
import { TOTP } from "otpauth";
import { randomBytes } from "node:crypto";

it("requires the second step, revokes old sessions and consumes recovery codes exactly once", async () => {
  process.env.ADMIN_TOTP_KEY = randomBytes(32).toString("hex");
  const { app } = await import("../index.js"),
    { db } = await import("../db.js");
  const pin = process.env.ADMIN_PIN,
    base = "/api/admin/security",
    login = "/api/admin/login",
    second = "/api/admin/second";
  const a = request.agent(app),
    other = request.agent(app);
  const csrf = async (a) => (await a.get(base).expect(200)).body.csrf;
  for (const agent of [a, other])
    await agent.post(login).send({ pin }).expect(200);
  const header = "X-BC-CSRF",
    token = await csrf(a);
  await a
    .post(base + "/begin")
    .send({ pin })
    .expect(403);
  await a
    .post(base + "/begin")
    .set(header, token)
    .set("Origin", "https://wrong.invalid")
    .send({ pin })
    .expect(403);
  const {
    body: { secret, uri, codes },
  } = await a
    .post(base + "/begin")
    .set(header, token)
    .send({ pin })
    .expect(200);
  expect(uri.startsWith("otpauth://totp/")).toBe(true);
  const otp = new TOTP({ secret }),
    code = otp.generate();
  await a
    .post(base + "/confirm")
    .set(header, token)
    .send({ code })
    .expect(409);
  await a
    .post(base + "/confirm")
    .set(header, token)
    .send({ code, saved: true })
    .expect(200);
  expect(
    db.prepare("SELECT cipher FROM admin_state").get().cipher,
  ).not.toContain(secret);
  await other.get(base).expect(401);
  const login2 = async (b) =>
    expect((await b.post(login).send({ pin }).expect(200)).body.second).toBe(
      true,
    );
  await login2(other);
  await other.get("/api/admin/orders").expect(401);
  await other.post(second).send({ code }).expect(401);
  await other
    .post(second)
    .send({ code: otp.generate({ timestamp: Date.now() - 120000 }) })
    .expect(401);
  const b = request.agent(app);
  await login2(b);
  const both = await Promise.all(
    [other, b].map((agent) => agent.post(second).send({ code: codes[0] })),
  );
  expect(both.map((x) => x.status).sort()).toEqual([200, 401]);
  const fresh = await csrf(a);
  await a
    .post(base + "/disable")
    .set(header, fresh)
    .send({ pin, code: codes[1] })
    .expect(401);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.advanceTimersByTime(61000);
    const c = request.agent(app);
    await login2(c);
    await c.post(second).send({ code: otp.generate() }).expect(200);
    vi.advanceTimersByTime(61000);
    await a
      .post(base + "/regenerate")
      .set(header, fresh)
      .send({ pin, code: otp.generate() })
      .expect(200);
    await c.get(base).expect(401);
    await login2(c);
    await c.post(second).send({ code: codes[1] }).expect(401);
    vi.advanceTimersByTime(310000);
    await c.post(second).send({ code: otp.generate() }).expect(401);
    await a
      .post(base + "/disable")
      .set(header, await csrf(a))
      .send({ pin, code: otp.generate() })
      .expect(200);
    expect((await a.get(base)).body.enabled).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
