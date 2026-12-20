import { randomUUID, randomBytes, createHash } from "node:crypto";
import { requireAdmin } from "./middleware.js";
import express from "express";

const digest = (input) => createHash("sha256").update(input).digest("hex");
export function digitalTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS digital_assets(
   id TEXT PRIMARY KEY, title TEXT NOT NULL, version TEXT NOT NULL, sats INTEGER NOT NULL,
   hash TEXT NOT NULL, content BLOB NOT NULL, active INTEGER DEFAULT 1, created INTEGER NOT NULL,
   UNIQUE(title,version));
 CREATE TABLE IF NOT EXISTS digital_purchases(
   orderId TEXT PRIMARY KEY REFERENCES orders(id), asset TEXT NOT NULL REFERENCES digital_assets(id),
   granted INTEGER, token TEXT, expires INTEGER, downloads INTEGER DEFAULT 0)`);
}
export function registerDigital(
  app,
  db,
  security,
  Orders,
  { enabled, invoice },
) {
  digitalTables(db);
  const path = "/api/admin/digital",
    pub = "/api/digital";
  const owner = (req) =>
    req.session.nostrPubkey
      ? "nostr:" + req.session.nostrPubkey
      : req.session.cid;
  // Edition-specific private files never belong to the public digital catalog.
  const catalog = app.locals.catalogAssetPredicate || "1";
  const metadata = "id,title,version,sats,hash,length(content) bytes,active";
  const opts = (req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (req.method !== "GET" && req.get("Sec-Fetch-Site") !== "same-origin")
      return res.sendStatus(403);
    next();
  };
  const windows = new Map();
  function limited(req, res, next) {
    const now = Date.now();
    if (windows.size >= 5000)
      for (const [id, value] of windows)
        if (value.until < now) windows.delete(id);
    const id = req.ip;
    if (!windows.has(id) && windows.size >= 5000) return res.sendStatus(429);
    let w = windows.get(id);
    if (!w || w.until < now)
      windows.set(id, (w = { until: now + 60000, n: 0 }));
    if (++w.n > 12) return res.sendStatus(429);
    next();
  }
  app.get(path, requireAdmin, (_req, res) =>
    res.json({
      enabled,
      assets: db
        .prepare(
          "SELECT " + metadata + " FROM digital_assets WHERE "+catalog+" ORDER BY created DESC",
        )
        .all(),
    }),
  );
  app.post(
    path,
    requireAdmin,
    security.csrf,
    express.raw({
      type: "application/octet-stream",
      limit: "8mb",
      inflate: false,
    }),
    (req, res) => {
      const { title, version, price } = req.query,
        sats = Number(price);
      if (
        typeof title !== "string" ||
        !title.trim() ||
        title.length > 100 ||
        typeof version !== "string" ||
        !/^[-.\w]{1,30}$/.test(version) ||
        !Number.isSafeInteger(sats) ||
        sats < 1 ||
        sats > 2100000000000000 ||
        !Buffer.isBuffer(req.body) ||
        !req.body.length
      )
        return res.sendStatus(400);
      const id = randomUUID();
      try {
        db.prepare(
          "INSERT INTO digital_assets(id,title,version,sats,hash,content,created,active) VALUES(?,?,?,?,?,?,?,0)",
        ).run(
          id,
          title.trim(),
          version,
          sats,
          digest(req.body),
          req.body,
          Date.now(),
        );
        res.json({ id });
      } catch {
        res.sendStatus(409);
      }
    },
  );
  app.post(path + "/availability", requireAdmin, security.csrf, (req, res) => {
    if (
      typeof req.body?.active !== "boolean" ||
      typeof req.body.id !== "string"
    )
      return res.sendStatus(400);
    if (!db.prepare("UPDATE digital_assets SET active=? WHERE id=? AND "+catalog).run(
      +req.body.active,
      req.body.id,
    ).changes) return res.sendStatus(404);
    res.json({ ok: true });
  });
  app.get(pub, opts, (req, res) => {
    const assets = enabled
      ? db
          .prepare(
            "SELECT " +
              metadata +
              " FROM digital_assets WHERE active=1 AND "+catalog+" ORDER BY created DESC",
          )
          .all()
      : [];
    const rights = db
      .prepare(
        `SELECT d.orderId,a.title,a.version,a.hash FROM digital_purchases d JOIN orders o ON o.id=d.orderId
     JOIN digital_assets a ON a.id=d.asset WHERE d.granted IS NOT NULL AND o.clientId IN (?,?) AND d.asset IN (SELECT id FROM digital_assets WHERE ${catalog})`,
      )
      .all(owner(req), req.session.cid);
    res.json({ assets, rights });
  });
  app.post(pub + "/invoice", opts, limited, async (req, res) => {
    if (!enabled) return res.sendStatus(404);
    const { asset, email, expected } = req.body || {};
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof asset !== "string"
    )
      return res.sendStatus(400);
    let order;
    try {
      const item = db
        .prepare(
          "SELECT " + metadata + " FROM digital_assets WHERE id=? AND active=1 AND "+catalog,
        )
        .get(asset);
      if (!item || item.sats !== expected) return res.sendStatus(409);
      order = db
        .transaction(() => {
          const created = Orders.create({
            items: [],
            subtotalSats: item.sats,
            totalSats: item.sats,
            shippingSats: 0,
            clientId: owner(req),
            contactEmail: email,
            paymentMethod: "lightning",
          });
          db.prepare(
            "INSERT INTO digital_purchases(orderId,asset) VALUES(?,?)",
          ).run(created.id, asset);
          return created;
        })
        .immediate();
      const payment = await invoice(item.sats);
      if (
        !payment?.paymentHash ||
        !payment.paymentRequest ||
        payment.satoshis !== item.sats
      )
        throw Error();
      db.transaction(() => {
        if (Orders.byPaymentHash(payment.paymentHash)) throw Error();
        const result = db
          .prepare(
            `UPDATE orders SET paymentRequest=?, paymentHash=?, lnurlVerifyUrl=?, lnurlExpiresAt=?
         WHERE id=? AND status='PENDING'`,
          )
          .run(
            payment.paymentRequest,
            payment.paymentHash,
            payment.verifyUrl || "",
            payment.expiresAt || 0,
            order.id,
          );
        if (result.changes !== 1) throw Error();
      }).immediate();
      res.json({
        id: order.id,
        request: payment.paymentRequest,
        hash: payment.paymentHash,
      });
    } catch {
      if (order) Orders.finishPending(order.id, "FAILED");
      res.sendStatus(409);
    }
  });
  // A short-lived token is bound to the authenticated session and travels only in the POST body.
  app.post(pub + "/token", opts, limited, (req, res) => {
    const token = randomBytes(32).toString("base64url");
    if (
      typeof req.body?.id !== "string" ||
      !db
        .prepare(
          `UPDATE digital_purchases SET token=?,expires=? WHERE orderId=? AND granted IS NOT NULL
       AND asset IN (SELECT id FROM digital_assets WHERE ${catalog}) AND orderId IN (SELECT id FROM orders WHERE clientId IN (?,?))`,
        )
        .run(
          digest(token),
          Date.now() + 60000,
          req.body.id,
          owner(req),
          req.session.cid,
        ).changes
    )
      return res.sendStatus(404);
    res.json({ token });
  });
  app.post(pub + "/download", opts, limited, (req, res) => {
    if (typeof req.body?.token !== "string") return res.sendStatus(404);
    const asset = db
      .transaction(() => {
        const row = db
          .prepare(
            `UPDATE digital_purchases SET downloads=downloads+1,token=NULL,expires=NULL WHERE token=? AND expires>? AND granted IS NOT NULL
       AND asset IN (SELECT id FROM digital_assets WHERE ${catalog}) AND orderId IN (SELECT id FROM orders WHERE clientId IN (?,?)) RETURNING asset`,
          )
          .get(digest(req.body.token), Date.now(), owner(req), req.session.cid);
        if (!row) return;
        return db
          .prepare("SELECT hash,content FROM digital_assets WHERE id=? AND "+catalog)
          .get(row.asset);
      })
      .immediate();
    if (!asset || digest(asset.content) !== asset.hash)
      return res.sendStatus(404);
    res
      .set("Content-Security-Policy", "sandbox; default-src 'none'")
      .attachment("purchase.bin")
      .type("application/octet-stream")
      .send(asset.content);
  });
}
