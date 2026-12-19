import { edition } from "./edition.js";
// Disposable, synthetic update exercise. Never import an operator environment or a signing key.
import {
  createHash,
  generateKeyPairSync,
  sign,
  randomBytes,
  randomInt,
} from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import express from "express";
import { adminSecurity } from "./admin-security.js";
import { sessions, requireAdmin } from "./middleware.js";
import { updates } from "./signed-release.js";
import { recoveryRoutes } from "./recovery-routes.js";
process.umask(0o077);
const work = mkdtempSync(join(tmpdir(), "bc-release-test-"));
for (const name of Object.keys(process.env))
  if (name !== "PATH") delete process.env[name];
const pin = String(randomInt(10000000, 100000000)),
  secret = randomBytes(32).toString("hex");
Object.assign(process.env, {
  HOME: work,
  NODE_ENV: "test",
  DOTENV_CONFIG_PATH: "/dev/null",
  DB_FILE: join(work, "shop.db"),
  SESSION_SECRET: secret,
  ADMIN_PIN: pin,
  ADMIN_TOTP_KEY: randomBytes(32).toString("hex"),
});
const { db, Settings } = await import("./db.js");
const app = express(),
  security = adminSecurity(db, { pin, secret, shop: () => "Lab" });
const dist = resolve(import.meta.dirname, "../client/dist");
const pairs = [generateKeyPairSync("ed25519"), generateKeyPairSync("ed25519")];
const keys = pairs.map((p) =>
  p.publicKey.export({ format: "pem", type: "spki" }),
);
const index = readFileSync(join(dist, "index.html"), "utf8");
let html = index;
function build(name, overrides) {
  const signed = JSON.stringify({
    format: 1,
    api: 1,
    schema: 1,
    migration: "none",
    edition,
    channel: "stable",
    sequence: 1,
    notes: "Studio · B",
    issued: Date.now(),
    expires: Date.now() + 3600000,
    ...overrides,
  });
  const signatures = pairs.map((p) =>
    sign(null, Buffer.from(signed), p.privateKey).toString("base64"),
  );
  writeFileSync(
    join(work, name + ".bcupdate"),
    JSON.stringify({ signed, signatures }),
    { flag: "wx", mode: 0o600 },
  );
}
const files = [
  "index.html",
  ...readdirSync(join(dist, "assets")).map((name) => "assets/" + name),
].map((name) => {
  const body =
    name === "index.html"
      ? index.replace("<body ", '<body data-release="B" ')
      : readFileSync(join(dist, name), "utf8");
  return {
    name,
    body,
    sha256: createHash("sha256").update(body).digest("hex"),
  };
});
build("web", { id: "web", files });
build("extension", {
  id: "packing-list",
  files: [],
  capability: "admin-packing-list-v1",
});
build("fail", { id: "web", sequence: 2, files });
app.use((req, res, next) => {
  if (
    req.headers.host !== "127.0.0.1:8080" ||
    (req.method !== "GET" && req.get("Origin") !== "http://127.0.0.1:8080")
  )
    return res.sendStatus(403);
  res.set(
    "Content-Security-Policy",
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  );
  next();
});
app.use(sessions(secret), security.guard, express.json({ limit: "6mb" }));
security.register(app);
app.get("/api/admin/me", (req, res) =>
  res.json({ loggedIn: !!req.session.admin, lang: "it" }),
);
app.get("/api/admin/config", (_req, res) => res.json({ lang: "it" }));
app.get("/api/admin/overview", requireAdmin, (_req, res) =>
  res.json({ studio: true }),
);
app.get("/api/public-settings", (_req, res) =>
  res.json({ ...Settings.getPublic(), studioLocal: true }),
);
app.get("/api/nostr/me", (_req, res) => res.json({ loggedIn: false }));
app.get("/api/health", (_req, res) => res.json({ ok: true }));
const updater = updates(app, db, security, {
  keys,
  supported: true,
  activate: (value) => (html = value || index),
  probe: async (item) => {
    const response = await fetch("http://127.0.0.1:8080/api/health");
    return (await response.json()).ok && item.sequence !== 2;
  },
});
recoveryRoutes(app, db, security, {
  updater,
  studio: true,
  root: join(work, "backups"),
});
app.use("/bancarella",express.static(join(dist,"bancarella"),{index:false}));
app.use("/assets", express.static(join(dist, "assets"), { index: false }));
app.get(/^\/admin(?:\/.*)?$/, (_req, res) => res.type("html").send(html));
app.listen(8080, "127.0.0.1", () =>
  console.log("Synthetic packages", work, "PIN:", pin),
);
