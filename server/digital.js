import sharp from "sharp";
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
   granted INTEGER, token TEXT, expires INTEGER, downloads INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS digital_catalog_states(asset TEXT PRIMARY KEY REFERENCES digital_assets(id) ON DELETE CASCADE, state TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS digital_page(id INTEGER PRIMARY KEY CHECK(id=1),sales INTEGER,menu INTEGER,footer INTEGER);
 CREATE TABLE IF NOT EXISTS digital_details(asset TEXT PRIMARY KEY REFERENCES digital_assets(id) ON DELETE CASCADE,
 description TEXT,cover BLOB)`);
}
export function registerDigital(
  app,
  db,
  security,
  Orders,
  { enabled, invoice, available = true },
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
  function page(){
    const row=db.prepare("SELECT sales,menu,footer FROM digital_page WHERE id=1").get();
    const sales=!!(available && (row ? row.sales : enabled));
    return {enabled:sales,menu:sales && !!row?.menu,footer:sales && (!row || !!row.footer)};
  }
  app.locals.digitalPage=page;
  const metadata = `id,title,version,sats,hash,length(content) bytes,active,
    COALESCE((SELECT description FROM digital_details WHERE asset=digital_assets.id),'') description,
    EXISTS(SELECT 1 FROM digital_details WHERE asset=digital_assets.id AND cover IS NOT NULL) hasCover`;
  const visible = db.prepare("SELECT sales,menu,footer FROM digital_page WHERE id=1");
  app.post(path+"/page",requireAdmin,security.csrf,(req,res)=>{
    const {sales,menu,footer}=req.body||{};
    if (![sales,menu,footer].every(v=>typeof v==="boolean")) return res.sendStatus(400);
    if (sales && !available) return res.sendStatus(409);
    db.prepare("INSERT OR REPLACE INTO digital_page VALUES(1,?,?,?)").run(+sales,+menu,+footer);
    res.json(page());
  });
  const image = db.prepare("SELECT cover FROM digital_details WHERE asset IN (SELECT id FROM digital_assets WHERE id=? AND (active=1 OR ?=1) AND "+catalog+")");
  function cover(admin) {
    return (req,res)=>{
      if (!admin && !page().enabled) return res.sendStatus(404);
      const data=image.get(req.params.id,+admin)?.cover;
      if (!data) return res.sendStatus(404);
      res.set({"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"}).type("image/webp").send(data);
    };
  }
  app.get(path+"/cover/:id",requireAdmin,cover(true));
  app.get(pub+"/cover/:id",cover(false));
  const adminMetadata = metadata + ",COALESCE((SELECT state FROM digital_catalog_states WHERE asset=digital_assets.id),CASE WHEN active=1 THEN 'active' ELSE 'inactive' END) state,EXISTS(SELECT 1 FROM digital_purchases WHERE asset=digital_assets.id) protected";
  const setState = db.prepare("INSERT INTO digital_catalog_states(asset,state) VALUES(?,?) ON CONFLICT(asset) DO UPDATE SET state=excluded.state");
  const lookup = db.prepare("SELECT "+adminMetadata+" FROM digital_assets WHERE id=? AND "+catalog);
  const fail = (res,status,code) => res.status(status).json({code});
  function valid(title,version,sats) {
    return typeof title==="string" && title.trim() && title.length<=100 &&
      typeof version==="string" && /^[-.\w]{1,30}$/.test(version) &&
      Number.isSafeInteger(sats) && sats>=1 && sats<=2100000000000000;
  }
  function saveError(res,error) {
    if (error.code==="SQLITE_CONSTRAINT_UNIQUE") return fail(res,409,"DUPLICATE_VERSION");
    return fail(res,500,"SAVE_FAILED");
  }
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
      ...page(), available,
      visibility:visible.get()||{sales:+!!enabled,menu:0,footer:+!!enabled},
      assets: db
        .prepare(
          "SELECT " + adminMetadata + " FROM digital_assets WHERE "+catalog+" ORDER BY created DESC",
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
      limit: "9mb",
      inflate: false,
    }),
    async (req, res) => {
      let {title,version,price}=req.query;
      let content=req.body, description="", cover=null;
      if (!Buffer.isBuffer(content)) return fail(res,400,"FILE_SIZE");
      if (req.get("X-BC-Digital")==="1") {
        try {
          const n=content.readUInt32BE();
          if (!n || n>32768 || n+4>content.length) throw Error();
          const fields=JSON.parse(content.subarray(4,n+4));
          ({title,version,price,description}=fields);
          const bytes=fields.cover;
          if (!Number.isSafeInteger(bytes)||bytes<0||bytes>983040 ||
              typeof description!=="string"||description.length>4000) throw Error();
          if (bytes) {
            const source=content.subarray(4+n,4+n+bytes);
            const img=sharp(source,{limitInputPixels:24000000,failOn:"warning"});
            const info=await img.metadata();
            if (!["jpeg","png","webp"].includes(info.format)||info.pages>1) throw Error();
            cover=await img.rotate().resize({width:1400,height:1400,fit:"inside",withoutEnlargement:true}).webp({quality:90}).toBuffer();
          }
          content=content.subarray(4+n+bytes);
        } catch {return fail(res,400,"INVALID_METADATA")}
      }
      const sats = Number(price);
      if (!valid(title,version,sats)) return fail(res,400,"INVALID_METADATA");
      if (!content.length || content.length>8388608)
        return fail(res,413,"FILE_SIZE");
      const id = randomUUID();
      try {
        db.transaction(() => {
        db.prepare(
          "INSERT INTO digital_assets(id,title,version,sats,hash,content,created,active) VALUES(?,?,?,?,?,?,?,0)",
        ).run(
          id,
          title.trim(),
          version,
          sats,
          digest(content),
          content,
          Date.now(),
        );
        db.prepare("INSERT INTO digital_details VALUES(?,?,?)").run(id,description,cover);
        setState.run(id,"draft");
        }).immediate();
        res.json({ id });
      } catch (error) {
        saveError(res,error);
      }
    },
  );
  app.post(path + "/availability", requireAdmin, security.csrf, (req, res) => {
    if (
      typeof req.body?.active !== "boolean" ||
      typeof req.body.id !== "string"
    )
      return res.sendStatus(400);
    const result=db.transaction(() => {
      if (!lookup.get(req.body.id)) return false;
      db.prepare("UPDATE digital_assets SET active=? WHERE id=?").run(+req.body.active,req.body.id);
      setState.run(req.body.id,req.body.active?"active":"withdrawn");
      return true;
    }).immediate();
    if (!result) return fail(res,404,"NOT_FOUND");
    res.json({ok:true});
  });
  app.post(path+"/manage",requireAdmin,security.csrf,(req,res) => {
    const {id,action,title,version,sats}=req.body||{};
    if (typeof id!=="string" || !["edit","archive","delete"].includes(action))
      return fail(res,400,"INVALID_METADATA");
    try {
      const result=db.transaction(() => {
        const item=lookup.get(id);
        if (!item) return "NOT_FOUND";
        if (action==="edit") {
          if (!valid(title,version,sats)) return "INVALID_METADATA";
          if (item.protected && (title.trim()!==item.title || version!==item.version))
            return "HAS_ORDERS";
          db.prepare("UPDATE digital_assets SET title=?,version=?,sats=? WHERE id=?").run(title.trim(),version,sats,id);
        } else if (action==="archive") {
          db.prepare("UPDATE digital_assets SET active=0 WHERE id=?").run(id);
          setState.run(id,"archived");
        } else {
          if (item.protected) return "HAS_ORDERS";
          if (item.active) return "ACTIVE";
          db.prepare("DELETE FROM digital_details WHERE asset=?").run(id);
          db.prepare("DELETE FROM digital_catalog_states WHERE asset=?").run(id);
          db.prepare("DELETE FROM digital_assets WHERE id=?").run(id);
        }
        return null;
      }).immediate();
      if (result) return fail(res,result==="NOT_FOUND"?404:result==="INVALID_METADATA"?400:409,result);
      res.json({ok:true});
    } catch(error) { return saveError(res,error); }
  });
  app.get(pub, opts, (req, res) => {
    const assets = page().enabled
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
    const mode=app.locals.paymentOptions?.()?.mode||"bitcoin";
    res.json({ assets:assets.map(a=>({...a,minor:app.locals.digitalQuote?.(a)?.minor||null})), rights, mode });
  });
  app.post(pub + "/invoice", opts, limited, async (req, res) => {
    if (!page().enabled) return res.sendStatus(404);
    if (app.locals.paymentOptions?.()?.mode==="fiat") return res.sendStatus(409);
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
  app.post(pub+"/checkout",opts,limited,async(req,res)=>{
    if (!page().enabled || !app.locals.digitalCheckout) return res.sendStatus(404);
    const {asset,email,expected,minor,token}=req.body||{};
    if (typeof asset!=="string"||typeof email!=="string"||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||
        typeof token!=="string"||!/^[a-f0-9-]{36}$/.test(token))return res.sendStatus(400);
    try {
      const item=lookup.get(asset);
      if (!item?.active||item.sats!==expected) return res.sendStatus(409);
      const result=await app.locals.digitalCheckout({item,email,minor,token,buyer:owner(req)});
      res.json(result);
    } catch {res.sendStatus(409)}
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
