import { edition } from "../edition.js";
import { it, expect } from "vitest";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { updates, verifyPackage } from "../signed-release.js";
import request from "supertest";
import express from "express";
import { freshDb } from "./helpers.js";
import { securityTables } from "../admin-security.js";
import { sessions } from "../middleware.js";
const pairs = [generateKeyPairSync("ed25519"), generateKeyPairSync("ed25519")];
const keys = pairs.map((p) =>
  p.publicKey.export({ format: "pem", type: "spki" }),
);
const file = (name, body) => ({
  name,
  body,
  sha256: createHash("sha256").update(body).digest("hex"),
});
function pack(changes = {}) {
  const signed = JSON.stringify({
    format: 1,
    api: 1,
    schema: 1,
    migration: "none",
    edition,
    channel: "stable",
    sequence: 1,
    notes: "New web",
    id: "web",
    issued: Date.now() - 1e4,
    expires: Date.now() + 1e4,
    files: [
      file(
        "index.html",
        '<div id="root">B</div><script src="/assets/Web-B.js"></script>',
      ),
      file("assets/Web-B.js", "document.title='B'"),
    ],
    ...changes,
  });
  return {
    signed,
    signatures: pairs.map((p) =>
      sign(null, Buffer.from(signed), p.privateKey).toString("base64"),
    ),
  };
}
it("rejects expired metadata, wrong edition, dependencies, signature reuse, path escapes and mismatched hashes", () => {
  const valid = pack();
  expect(verifyPackage(valid, keys).sequence).toBe(1);
  for (const invalid of [
    { ...valid, signed: valid.signed + " " },
    { ...valid, signatures: [valid.signatures[0], valid.signatures[0]] },
    pack({ edition: "incompatible" }),
    pack({ expires: Date.now() - 1 }),
    pack({ api: 2 }),
    pack({ migration: "unsafe" }),
    pack({ files: [file("../test", "x")] }),
    pack({
      files: [{ ...file("assets/abc.js", "original"), body: "modified" }],
    }),
  ])
    expect(() => verifyPackage(invalid, keys)).toThrow();
});
it("switches signed web assets, keeps newer orders on rollback and rejects replay after failed health", async () => {
  const { db, Orders } = await freshDb();
  securityTables(db);
  const app = express();
  app.use(sessions("fixture"));
  let html,
    healthy = true;
  const { apply } = updates(
    app,
    db,
    { csrf: (_req, _res, next) => next() },
    {
      keys,
      supported: true,
      activate: (index) => (html = index || "A"),
      probe: () => healthy,
    },
  );
  app.get("/", (_, res) => res.send(html));
  const install = (sequence, snapshot = async () => {}) =>
    apply({ operation: "install", envelope: pack({ sequence }) }, snapshot);
  await expect(
    install(1, () => {
      throw Error("Disk full");
    }),
  ).rejects.toThrow();
  await request(app).get("/").expect(200, "A");
  await install(1);
  await request(app).get("/").expect(200, /Web-B/);
  await request(app).get("/assets/Web-B.js").expect(200, /title/);
  const o = Orders.create({
    items: [],
    totalSats: 100,
    subtotalSats: 100,
    shippingSats: 0,
  });
  await expect(install(2)).rejects.toThrow();
  Orders.markPaidByHash("absent");
  Orders.setStatus(o.id, "PAID");
  await apply({ operation: "rollback" }, async () => {});
  expect(Orders.get(o.id).status).toBe("PAID");
  expect(html).toBe("A");
  await expect(install(1)).rejects.toThrow();
  healthy = false;
  await expect(install(2)).rejects.toThrow();
  expect(html).toBe("A");
  await expect(install(2)).rejects.toThrow();
  await request(app).get("/api/admin/updates/packing-list").expect(401);
});
it("tracks local extensions across restarts, backup failure and health rollback without a fictitious download",async()=>{
  const {db}=await freshDb();
  securityTables(db);
  let healthy=true;
  function boot(){
    const app=express();
    app.use((req,res,next)=>{req.session={admin:true};next()});
    const u=updates(app,db,{csrf:(_req,_res,next)=>next()},{keys,supported:true,probe:()=>healthy});
    const read=async()=> (await request(app).get("/api/admin/updates").expect(200)).body.modules.packing;
    const install=(sequence,backup=async()=>{})=>u.apply({operation:"install",envelope:pack({sequence,id:"packing-list",capability:"admin-packing-list-v1",files:[]})},backup);
    return {read,install,disable:()=>u.apply({operation:"disable"},async()=>{})};
  }
  const a=boot();
  await expect(a.install(1,async()=>{throw Object.assign(Error("PRIVATE"),{code:"ENOSPC"})})).rejects.toThrow();
  expect(await a.read()).toMatchObject({phase:"failed",reason:"space",backupVerified:false});
  await a.install(1,async()=>{
    expect(await a.read()).toMatchObject({phase:"backup",backupVerified:false});
    expect((await boot().read()).phase).toBe("interrupted");
  });
  expect(await boot().read()).toMatchObject({phase:"installed",active:1,backupVerified:true});
  healthy=false;
  await expect(a.install(2)).rejects.toThrow();
  expect(await boot().read()).toMatchObject({phase:"rollback",active:1,sequence:2});
  await expect(a.install(2)).rejects.toThrow();
  await a.disable();
  expect(await boot().read()).toMatchObject({phase:"disabled",active:0});
  expect(JSON.stringify(await a.read())).not.toMatch(/PRIVATE|received|total/);
  db.close();
});
export { keys, pack };
