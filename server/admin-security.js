import {
  randomBytes,
  createHash,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  scrypt,
} from "node:crypto";
import { promisify } from "node:util";
import { Secret, TOTP } from "otpauth";
import { requireAdmin } from "./middleware.js";
import { createAdminLoginLimiter } from "./admin-login-limiter.js";

const token = () => randomBytes(32).toString("base64url");
const hash = (s) => createHash("sha256").update(String(s)).digest("hex");
const same = (a, b) =>
  timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
const derive = (pin, salt) =>
  promisify(scrypt)(pin, salt, 32, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 160 * 1024 * 1024,
  });
export async function makePinHash(pin) {
  if (typeof pin !== "string" || pin.length < 15 || pin.length > 256)
    throw Error("Use 15–256 characters");
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + (await derive(pin, salt)).toString("hex");
}
export function securityTables(db) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS admin_password(id INTEGER PRIMARY KEY CHECK(id=1),encoded TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS admin_state(id INTEGER PRIMARY KEY CHECK(id=1),cipher TEXT,last INTEGER,revision INTEGER NOT NULL DEFAULT 0);
 INSERT OR IGNORE INTO admin_state(id) VALUES(1);
 CREATE TABLE IF NOT EXISTS admin_sessions(id INTEGER PRIMARY KEY, digest TEXT UNIQUE NOT NULL, created INTEGER, expires INTEGER, full INTEGER);
 CREATE TABLE IF NOT EXISTS admin_codes(digest TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS admin_events(id INTEGER PRIMARY KEY,at INTEGER,kind TEXT);
 CREATE TABLE IF NOT EXISTS recovery_state(id INTEGER PRIMARY KEY CHECK(id=1),hold INTEGER NOT NULL DEFAULT 0, lastBackup TEXT, reminder INTEGER DEFAULT 7);
 INSERT OR IGNORE INTO recovery_state(id) VALUES(1)`);
}
export function audit(db, kind) {
  db.prepare("INSERT INTO admin_events(at,kind) VALUES(?,?)").run(
    Date.now(),
    kind,
  );
  db.prepare(
    "DELETE FROM admin_events WHERE id <= (SELECT max(id)-500 FROM admin_events) OR at<?",
  ).run(Date.now() - 90 * 86400000);
}
export function rotateFactor(db, cipher, last, codes) {
  db.prepare(
    "UPDATE admin_state SET cipher=?,last=?,revision=revision+1 WHERE id=1",
  ).run(cipher, last);
  db.exec("DELETE FROM admin_sessions; DELETE FROM admin_codes");
  for (const code of codes)
    db.prepare("INSERT INTO admin_codes VALUES(?)").run(hash(code));
}
export function enrollment(label) {
  const otp = new TOTP({
    issuer: "Bancarella",
    label: label.replace(/[:\x00-\x1f]/g, " ").slice(0, 60) || "Admin",
    secret: new Secret({ size: 20 }),
  });
  return {
    uri: otp.toString(),
    secret: otp.secret.base32,
    codes: Array.from({ length: 10 }, () => randomBytes(16).toString("hex")),
  };
}
export function checkTotp(secret, code, last) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const timestamp = Date.now();
  const delta = new TOTP({ secret }).validate({
    token: code,
    window: 1,
    timestamp,
  });
  const step = Math.floor(timestamp / 30000) + delta;
  return delta !== null && step > (last ?? -1) ? step : null;
}
export function vault(material) {
  const key = hkdfSync("sha256", material, "Bancarella", "admin-totp/v1", 32);
  return {
    seal(secret) {
      if (material.trim().length < 32)
        throw Error("Missing encryption material");
      const iv = randomBytes(12),
        box = createCipheriv("aes-256-gcm", key, iv);
      return Buffer.concat([
        iv,
        box.update(secret),
        box.final(),
        box.getAuthTag(),
      ]).toString("base64");
    },
    open(value) {
      const b = Buffer.from(value, "base64"),
        box = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
      box.setAuthTag(b.subarray(-16));
      return Buffer.concat([
        box.update(b.subarray(12, -16)),
        box.final(),
      ]).toString();
    },
  };
}
export function adminSecurity(
  db,
  {
    pin,
    secret,
    pinHash = process.env.ADMIN_PIN_HASH,
    material = process.env.ADMIN_TOTP_KEY || secret,
    shop,
  },
) {
  securityTables(db);
  const box = vault(material),
    limiter = createAdminLoginLimiter(),
    otpLimit = createAdminLoginLimiter();
  const state = () => db.prepare("SELECT * FROM admin_state WHERE id=1").get();
  const expiry = 5 * 60000,
    setups = new Map();
  let calculating = false;
  pinHash=db.prepare('SELECT encoded FROM admin_password WHERE id=1').pluck().get()||pinHash;
  if (pinHash && !/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(pinHash))
    throw Error("Invalid ADMIN_PIN_HASH");
  if (state().cipher) box.open(state().cipher);
  const credential = (req) =>
    hash((pinHash || pin) + "\0" + req.session.adminId);
  const session = (req) =>
    req.session.adminId &&
    db
      .prepare("SELECT * FROM admin_sessions WHERE digest=? AND expires>?")
      .get(credential(req), Date.now());
  function guard(req, res, next) {
    if (req.session.adminId || req.session.admin)
      req.session.admin = !!session(req)?.full;
    if (/^\/api\/admin(?:\/|$)/i.test(req.path)) {
      res.set({
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      });
      if (req.method !== "GET" && req.method !== "HEAD") {
        try {
          const origin = req.get("Origin");
          if (
            (origin && new URL(origin).host !== req.get("host")) ||
            req.get("sec-fetch-site") === "cross-site" ||
            (origin &&
              process.env.NODE_ENV === "production" &&
              new URL(origin).protocol !== "https:")
          )
            return res.sendStatus(403);
        } catch {
          return res.sendStatus(403);
        }
      }
    }
    next();
  }
  function issue(req, full) {
    db.prepare("DELETE FROM admin_sessions WHERE digest=? OR expires<=?").run(
      credential(req),
      Date.now(),
    );
    req.session.adminId = token();
    req.session.admin = full;
    db.prepare(
      "INSERT INTO admin_sessions(digest,created,expires,full) VALUES(?,?,?,?)",
    ).run(
      credential(req),
      Date.now(),
      Date.now() + (full ? 8 * 3600000 : expiry),
      Number(full),
    );
    db.exec(
      "DELETE FROM admin_sessions WHERE id NOT IN (SELECT id FROM admin_sessions ORDER BY id DESC LIMIT 50)",
    );
    audit(db, full ? "login" : "challenge");
  }
  const reject = (req, res, limit = limiter) => {
    limit.recordFailure(req);
    audit(db, "denied");
    return res.status(401).json({ error: "Authentication failed" });
  };
  async function first(req, res, next) {
    const supplied = req.body?.pin;
    if (typeof supplied !== "string" || !supplied || supplied.length > 256)
      return reject(req, res);
    if (calculating) return res.sendStatus(429);
    calculating = true;
    let valid;
    try {
      valid = pinHash
        ? same(
            (await derive(supplied, pinHash.slice(0, 32))).toString("hex"),
            pinHash.slice(33),
          )
        : same(supplied, pin);
    } finally {
      calculating = false;
    }
    if (!valid) return reject(req, res);
    next();
  }
  function verify(req, allowCode = false) {
    const { cipher, last } = state();
    if (!cipher) return !allowCode;
    const code = req.body?.code;
    const step = checkTotp(box.open(cipher), code, last);
    if (step !== null) {
      db.prepare("UPDATE admin_state SET last=? WHERE id=1").run(step);
      return true;
    }
    if (
      allowCode &&
      typeof code === "string" &&
      /^[a-f0-9]{32}$/.test(code) &&
      db.prepare("DELETE FROM admin_codes WHERE digest=?").run(hash(code))
        .changes
    ) {
      audit(db, "recovery-code");
      return true;
    }
    return false;
  }
  function csrf(req, res, next) {
    if (req.get("X-BC-CSRF") !== hash("csrf:" + req.session.adminId))
      return res.sendStatus(403);
    next();
  }
  // Fresh factors are consumed in the request that executes the operation. No elevated cookie.
  function stepUp(action) {
    return [
      requireAdmin,
      csrf,
      limiter.middleware,
      first,
      otpLimit.middleware,
      (req, res, next) => {
        if (
          !session(req)?.full ||
          !db.transaction(() => verify(req)).immediate()
        )
          return reject(req, res, otpLimit);
        audit(db, "authorized." + action);
        next();
      },
    ];
  }
  function register(app) {
    const base = "/api/admin/security";
    app.post("/api/admin/login", limiter.middleware, first, (req, res) => {
      const second = !!state().cipher;
      issue(req, !second);
      if (!second) limiter.reset(req);
      res.json({ ok: !second, second });
    });
    app.post("/api/admin/second", otpLimit.middleware, (req, res) => {
      const ok = db
        .transaction(() => {
          if (session(req)?.full !== 0 || !verify(req, true)) return false;
          issue(req, true);
          return true;
        })
        .immediate();
      if (!ok) return reject(req, res, otpLimit);
      limiter.reset(req);
      otpLimit.reset(req);
      res.json({ ok: true });
    });
    app.post("/api/admin/logout", (req, res) => {
      db.prepare("DELETE FROM admin_sessions WHERE digest=?").run(
        credential(req),
      );
      req.session = null;
      res.json({ ok: true });
    });
    app.get(base, requireAdmin, (req, res) => {
      const id = session(req)?.id;
      if (!id) return res.sendStatus(401);
      res.json({
        enabled: !!state().cipher,
        protectedPin: !!pinHash,
        csrf: hash("csrf:" + req.session.adminId),
        remaining: db.prepare("SELECT count(*) n FROM admin_codes").get().n,
        events: db
          .prepare("SELECT at,kind FROM admin_events ORDER BY id DESC LIMIT 12")
          .all(),
        sessions: db
          .prepare(
            "SELECT created,expires,id=? AS current FROM admin_sessions WHERE full=1 AND expires>?",
          )
          .all(id, Date.now()),
        recovery: db
          .prepare("SELECT lastBackup,reminder FROM recovery_state")
          .get(),
      });
    });
    app.post(base+"/password",stepUp("password"),async (req,res)=>{
      const value=req.body.newPassword;
      if(typeof value!=="string"||value.length>256||value.trim().length<15||value!==value.trim()||same(value,req.body.pin))return res.sendStatus(400);
      if(calculating)return res.sendStatus(429);
      calculating=true;
      try{
        const encoded=await makePinHash(value);
        if(!session(req)?.full)return res.sendStatus(401);
        db.transaction(()=>{
          db.prepare("INSERT OR REPLACE INTO admin_password VALUES(1,?)").run(encoded);
          db.exec("DELETE FROM admin_sessions");
          audit(db,"password.changed");
        }).immediate();
        pinHash=encoded;
        setups.clear();
        req.session=null;
        res.json({ok:true});
      }finally{calculating=false}
    });
    app.post(base + "/begin", stepUp("enroll"), (req, res) => {
      if (state().cipher || material.trim().length < 32)
        return res.sendStatus(409);
      const result = enrollment(shop());
      const key = credential(req);
      const entry = {
        secret: result.secret,
        codes: result.codes.map(hash),
        until: Date.now() + expiry,
      };
      setups.set(key, entry);
      setTimeout(() => {
        if (setups.get(key) === entry) setups.delete(key);
      }, expiry).unref();
      res.json(result);
    });
    app.post(
      base + "/confirm",
      requireAdmin,
      csrf,
      otpLimit.middleware,
      (req, res) => {
        const setup = setups.get(credential(req));
        if (
          !setup ||
          setup.until < Date.now() ||
          state().cipher ||
          req.body?.saved !== true
        )
          return res.sendStatus(409);
        const step = checkTotp(setup.secret, req.body.code);
        if (step === null) return reject(req, res, otpLimit);
        db.transaction(() => {
          rotateFactor(db, box.seal(setup.secret), step, []);
          for (const digest of setup.codes)
            db.prepare("INSERT INTO admin_codes VALUES(?)").run(digest);
          issue(req, true);
          audit(db, "enabled");
        }).immediate();
        setups.clear();
        res.json({ ok: true });
      },
    );
    for (const action of ["disable", "regenerate", "revoke"]) {
      app.post(base + "/" + action, stepUp(action), (req, res) => {
        const { cipher, last } = state();
        if (action !== "revoke" && !cipher) return res.sendStatus(409);
        const codes = action === "regenerate" ? enrollment("Admin").codes : [];
        db.transaction(() => {
          if (action === "revoke") db.exec("DELETE FROM admin_sessions");
          else
            rotateFactor(db, action === "disable" ? null : cipher, last, codes);
          issue(req, true);
          audit(db, action);
        }).immediate();
        setups.clear();
        res.json({ ok: true, codes });
      });
    }
  }
  return { guard, register, stepUp, csrf };
}
