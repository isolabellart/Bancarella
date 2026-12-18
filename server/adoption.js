import { generateKeyPairSync, sign, randomInt } from "node:crypto";
import { requireAdmin } from "./middleware.js";
import { release } from "./recovery.js";

// No network transport is installed in this development build.
export function adoption(
  db,
  { send, clock = Date.now, edition = "free", version = release.version } = {},
) {
  db.exec(`CREATE TABLE IF NOT EXISTS adoption_consent(id INTEGER PRIMARY KEY CHECK(id=1),
   active INTEGER, consentAt INTEGER, lastSent INTEGER, due INTEGER, retries INTEGER,
   publicId TEXT,credential TEXT,registered INTEGER);
 INSERT OR IGNORE INTO adoption_consent VALUES(1,0,NULL,NULL,NULL,0,NULL,NULL,0)`);
  const state = () => db.prepare("SELECT * FROM adoption_consent").get();
  let job;
  const status = () => {
    const { active, consentAt, lastSent, publicId } = state();
    return {
      active: !!active,
      consentAt,
      lastSent,
      available: !!send,
      mayDelete: !!publicId && !active,
    };
  };
  function stop() {
    job?.abort();
    db.exec("UPDATE adoption_consent SET active=0,due=NULL");
  }
  function enable(reuse = false) {
    if (!send || state().active) throw Error("Unavailable");
    if (reuse && state().publicId) {
      db.prepare(
        "UPDATE adoption_consent SET active=1,consentAt=?,due=?,retries=0",
      ).run(clock(), clock());
      return;
    }
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    db.prepare(
      `UPDATE adoption_consent SET active=1,consentAt=?,lastSent=NULL,due=?,retries=0,registered=0,
     publicId=?,credential=?`,
    ).run(
      clock(),
      clock(),
      publicKey.export({ format: "jwk" }).x,
      privateKey.export({ type: "pkcs8", format: "pem" }),
    );
  }
  async function tick(deleting = false) {
    const s = state(),
      now = clock();
    if (
      !send ||
      job ||
      !s.publicId ||
      (deleting ? s.active : !s.active || s.due > now)
    )
      return false;
    const event = deleting ? "delete" : s.registered ? "heartbeat" : "register";
    const signed = JSON.stringify({
      protocol: 1,
      id: s.publicId,
      edition,
      version,
      event,
      epoch: Math.floor(now / 60000),
    });
    const signature = sign(null, Buffer.from(signed), s.credential).toString(
      "base64url",
    );
    job = new AbortController();
    try {
      const success = await send(
        { signed, signature },
        AbortSignal.any([job.signal, AbortSignal.timeout(3500)]),
      );
      if (job.signal.aborted || state().publicId !== s.publicId) return false;
      if (success !== true) throw Error();
      if (deleting)
        db.exec(
          "UPDATE adoption_consent SET publicId=NULL,credential=NULL,registered=0,consentAt=NULL,lastSent=NULL",
        );
      else
        db.prepare(
          "UPDATE adoption_consent SET registered=1,lastSent=?,due=?,retries=0 WHERE active=1",
        ).run(now, now + 86400000 + randomInt(3600000));
      return true;
    } catch {
      if (!deleting)
        db.prepare(
          "UPDATE adoption_consent SET retries=retries+1,due=? WHERE active=1 AND publicId=?",
        ).run(
          now + Math.min(86400000, 60000 * 2 ** Math.min(s.retries, 11)),
          s.publicId,
        );
      return false;
    } finally {
      job = null;
    }
  }
  return { status, enable, stop, tick };
}

export function adoptionRoutes(app, db, security, options = {}) {
  const client = adoption(db, options);
  // Only an explicitly provisioned build may inject a transport.
  if (options.send) {
    const timer = setInterval(() => {
      void client.tick().catch(() => {});
    }, 60000);
    timer.unref();
  }
  const path = "/api/admin/adoption";
  app.get(path, requireAdmin, (_req, res) => res.json(client.status()));
  app.post(path, requireAdmin, security.csrf, async (req, res) => {
    const { choice } = req.body || {};
    if (choice === "stop") client.stop();
    else if (!client.status().available) return res.sendStatus(503);
    else if (choice === "delete" && client.status().mayDelete) {
      if (!(await client.tick(true))) return res.sendStatus(503);
    } else if (choice === "consent" && !client.status().active)
      client.enable(client.status().mayDelete);
    else return res.sendStatus(400);
    res.json(client.status());
  });
}
