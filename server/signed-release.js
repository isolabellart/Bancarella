import {moduleProgress} from "./module-progress.js";
import {updateProgress} from "./update-progress.js";
import {initializeSlots} from "./runtime-finance.js";
import { edition } from "./edition.js";
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { requireAdmin } from "./middleware.js";
import { audit } from "./admin-security.js";

const digest = (b) => createHash("sha256").update(b).digest("hex");
function must(value) {
  if (!value) throw Error("Incompatible or untrusted package");
}
export function trustRoots() {
  try {
    return JSON.parse(
      readFileSync(new URL("./update-keys.json", import.meta.url), "utf8"),
    );
  } catch {
    return [];
  }
}
export function verifyManifest(envelope, keys, installed = false, expected = edition) {
  const { signed, signatures } = envelope;
  must(
    typeof signed === "string" &&
      Buffer.byteLength(signed) < 4 * 1024 ** 2 &&
      Array.isArray(signatures) &&
      signatures.length <= 5,
  );
  const message = Buffer.from(signed);
  const signers = new Set();
  for (const pem of keys) {
    const key = createPublicKey(pem);
    must(key.asymmetricKeyType === "ed25519");
    if (
      signatures.some(
        (s) =>
          typeof s === "string" &&
          s.length === 88 &&
          verify(null, message, key, Buffer.from(s, "base64")),
      )
    )
      signers.add(key.export({ format: "der", type: "spki" }).toString("hex"));
  }
  must(signers.size >= 2);
  const m = JSON.parse(signed);
  must(
    m.format === 1 &&
      m.edition === expected &&
      m.channel === "stable" &&
      m.api === 1 &&
      m.schema === 1 &&
      m.migration === "none",
  );
  must(
    Number.isSafeInteger(m.sequence) &&
      m.sequence > 0 &&
      typeof m.notes === "string" &&
      m.notes.length <= 2048,
  );
  must(
    Number.isSafeInteger(m.expires) &&
      Number.isSafeInteger(m.issued) &&
      m.expires > m.issued &&
      m.expires - m.issued <= 30 * 86400000,
  );
  if (!installed) must(m.issued <= Date.now() && m.expires > Date.now());
  return m;
}
export function verifyPackage(envelope,keys,installed=false) {
  const m=verifyManifest(envelope,keys,installed);
  must(["web", "packing-list"].includes(m.id));
  const files = new Map();
  must(Array.isArray(m.files) && m.files.length <= 128);
  for (const { name, body, sha256 } of m.files) {
    must(
      typeof name === "string" &&
        /^(?:index\.html|assets\/[a-zA-Z0-9_-]{1,120}\.(?:js|css))$/.test(
          name,
        ) &&
        !files.has(name),
    );
    must(
      typeof body === "string" && body.length > 0 && digest(body) === sha256,
    );
    files.set(name, body);
  }
  if (m.id === "web") {
    const html = files.get("index.html");
    must(html?.includes('id="root"'));
    const refs = Array.from(
      html.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g),
      (v) => v[1],
    );
    must(
      refs.some((s) => s.endsWith(".js")) && refs.every((s) => files.has(s)),
    );
  } else must(!files.size && m.capability === "admin-packing-list-v1");
  return { id: m.id, sequence: m.sequence, notes: m.notes, files };
}
export function updates(
  app,
  db,
  security,
  {
    keys = trustRoots(),
    supported = false,
    controller,
    activate = () => {},
    probe = () => true,
  } = {},
) {
  initializeSlots(db);
  const progress=controller && updateProgress(process.env.BC_RUNTIME_ROOT);
  const read = (id) =>
    db.prepare("SELECT * FROM release_slots WHERE id=?").get(id);
  const trusted = Array.isArray(keys) && keys.length >= 2;
  let web;
  function load(id) {
    const value = read(id)?.active;
    return value ? verifyPackage(JSON.parse(value), keys, true) : null;
  }
  const modules=moduleProgress(db,read,load);
  function refresh() {
    web = trusted && supported ? load("web") : null;
    activate(web?.files.get("index.html"));
  }
  function revert(id) {
    db.prepare(
      "UPDATE release_slots SET active=previous,previous=NULL,trial=0 WHERE id=?",
    ).run(id);
    audit(db, "rollback." + id);
  }
  // Any interrupted health check rolls back code, never the order database.
  db.transaction(() => {
    for (const r of db
      .prepare("SELECT id FROM release_slots WHERE trial=1")
      .all())
      revert(r.id);
  })();
  if (trusted)
    try {
      refresh();
    } catch {
      web = null;
      activate(null);
    }
  const prefix = "/api/admin/updates";
  app.post(prefix+"/catalog",requireAdmin,security.csrf,async(req,res)=>{
    if(!supported||!controller?.channel)return res.sendStatus(404);
    try{res.set("Cache-Control","no-store").json(await controller.channel.list(req.body?.access))}
    catch{res.sendStatus(422)}
  });
  app.get(prefix, requireAdmin, (req, res) => {
    const available = trusted && supported;
    let packing;
    if (available)
      try {
        packing = load("packing-list");
      } catch {}
    res.json({
      available,edition, runtime:controller?.info(), progress:progress?.status(),
      modules:{web:modules.status("web"),packing:modules.status("packing-list")},
      channel: "stable",
      web: web?.sequence || 0,
      packing: packing?.sequence || 0,
      notes: web?.notes || "",
      extensionNotes: packing?.notes || "",
    });
  });
  app.get(prefix + "/packing-list", requireAdmin, (req, res) => {
    if (!trusted || !supported || !load("packing-list"))
      return res.sendStatus(404);
    const rows = db
      .prepare(
        `SELECT id,items FROM orders WHERE status IN ('PAID','PREPARATION') AND (${app.locals.shopOrderPredicate||"1"}) ORDER BY createdAt LIMIT 100`,
      )
      .all();
    res.json(
      rows.map((r) => ({
        order: r.id,
        items: JSON.parse(r.items).map(({ title, qty }) => ({ title, qty })),
      })),
    );
  });
  app.get("/assets/:name", (req, res, next) => {
    const body = web?.files.get("assets/" + req.params.name);
    if (!body) return next();
    res
      .set({ "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache" })
      .type(req.params.name.endsWith(".js") ? "js" : "css")
      .send(body);
  });
  app.post(prefix + "/inspect", requireAdmin, security.csrf, (req, res) => {
    if (!supported || !trusted) return res.sendStatus(503);
    try {
      const { id, sequence, notes } = verifyPackage(req.body?.envelope, keys);
      must(sequence > (read(id)?.highest || 0));
      res.json({ id, sequence, notes });
    } catch {
      res.sendStatus(422);
    }
  });
  const applyRuntime = (body,snapshot,action) => progress ?
    progress.run(body,controller.info().active,snapshot,action,()=>
      !db.prepare("SELECT 1 FROM orders WHERE status IN ('PENDING','PAYMENT_REVIEW') LIMIT 1").get())
    : action(body,snapshot);
  let busy = false;
  return {
    async apply(body, snapshot) {
      const { operation,envelope }=body;
      must(supported && trusted && !busy);
      let observer;
      busy = true;
      try {
        if(operation==="download"){
          must(controller?.channel&&!controller.info().pending);
          const result=await applyRuntime(body,snapshot,controller.download);
          audit(db,"runtime.download");
          return result;
        }
        if(operation==="runtime"){
          must(controller);
          const result=await applyRuntime(body,snapshot,controller.request);
          audit(db,"runtime.request");
          return result;
        }
        must(!controller?.info().pending);
        must(["install", "rollback", "disable"].includes(operation));
        const install = operation === "install";
        const item = install
          ? verifyPackage(envelope, keys)
          : { id: operation === "rollback" ? "web" : "packing-list" };
        const old = read(item.id);
        if (install) must(item.sequence > (old?.highest || 0));
        else must(old?.active);
        const previous=load(item.id)?.sequence||0;
        const destination=install?item.sequence:operation==="rollback"&&old.previous?
          verifyPackage(JSON.parse(old.previous),keys,true).sequence:0;
        observer=modules.start(item.id,operation,destination,previous);
        observer.set("checking");
        const clear = () =>
          !db
            .prepare(
              "SELECT 1 FROM orders WHERE status IN ('PENDING','PAYMENT_REVIEW')",
            )
            .get();
        must(clear());
        observer.set("backup");
        await snapshot();
        observer.backed();
        if (install) verifyPackage(envelope, keys);
        observer.set("staging");
        db.transaction(() => {
          must(clear());
          must((read(item.id)?.highest || 0) === (old?.highest || 0));
          if (install) {
            db.prepare(
              `INSERT INTO release_slots(id,highest,active,previous,trial) VALUES(?,?,?,?,1)
          ON CONFLICT(id) DO UPDATE SET highest=excluded.highest,previous=excluded.previous,active=excluded.active,trial=1`,
            ).run(
              item.id,
              item.sequence,
              JSON.stringify(envelope),
              old?.active || null,
            );
          } else if (operation === "disable") {
            db.prepare(
              "UPDATE release_slots SET active=NULL,previous=NULL WHERE id=?",
            ).run(item.id);
          } else revert(item.id);
        }).immediate();
        try {
          refresh();
          observer.set("health");
          must((load(item.id)?.sequence||0)===destination);
          if (install) {
            must(load(item.id)?.sequence === item.sequence);
            must(
              db.prepare("SELECT count(*) FROM products").pluck().get() >= 0,
            );
            must(await probe(item));
          }
          db.prepare("UPDATE release_slots SET trial=0 WHERE id=?").run(
            item.id,
          );
          audit(db, operation + "." + item.id);
          observer.finish(install?"installed":operation==="disable"?"disabled":"rollback");
          return { ok: true, id: item.id, operationId:observer.id };
        } catch (error) {
          if (install) {
            revert(item.id);
            refresh();
            must(!read(item.id).trial&&(load(item.id)?.sequence||0)===previous);
            observer.finish("rollback",error);
            observer=null;
            throw error;
          }
          refresh();
          throw error;
        }
      } catch(error) {
        observer?.finish("failed",error);
        throw error;
      } finally {
        busy = false;
      }
    },
  };
}
