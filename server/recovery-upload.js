import { randomUUID, createHash } from "node:crypto";
import { mkdtemp, open, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import express from "express";
import { requireAdmin } from "./middleware.js";
import { MAX, space } from "./recovery.js";

// A single short-lived operation. Only encrypted file bytes go to disk.
// Each part is acknowledged after writing. Lost acknowledgements may be retried.
export function uploads(app, security, { root, privateRoot, acquire, release, verify }) {
  const part = 1024 * 1024, base = "/api/admin/recovery/upload/";
  let current;
  async function dispose(s) {
    clearTimeout(s.timer);
    s.password = null;
    if (s.work) await rm(s.work, {recursive:true, force:true}).catch(() => {});
    if (current === s) {
      current = null;
      release();
    }
  }
  function idle(s) {
    s.locked = false;
    s.timer = setTimeout(() => {
      s.locked = true;
      void dispose(s);
    }, 120000);
    s.timer.unref();
  }
  for (const action of ["verify","stage"]) {
    app.post(base + action, security.stepUp(action), async (req,res) => {
      const { password, bytes } = req.body;
      if (typeof password !== "string" || password.length < 16 ||
          Buffer.byteLength(password)>512 || password === req.body.pin ||
          !Number.isSafeInteger(bytes) || bytes < 52 || bytes >= MAX)
        return res.sendStatus(400);
      if (current || !acquire()) return res.sendStatus(429);
      const s = current = { id:randomUUID(), owner:req.session.adminId, action,
        password, bytes, offset:0, locked:true, until:Date.now()+3600000 };
      try {
        await privateRoot(resolve(root));
        await space(root, bytes * 3);
        s.work = await mkdtemp(join(root,"work-"));
        s.path = join(s.work,"input.bcbak");
        const fd = await open(s.path,"wx",0o600);
        await fd.close();
        idle(s);
        res.json({ id:s.id, part });
      } catch {
        await dispose(s);
        res.sendStatus(422);
      }
    });
  }
  const access = [requireAdmin, security.csrf, (req,res,next) => {
    const s = current;
    if (!s || !s.owner || s.owner !== req.session.adminId ||
        s.id !== req.get("X-BC-Upload") || Date.now()>s.until) return res.sendStatus(404);
    if (s.locked) return res.sendStatus(409);
    req.transfer = s;
    next();
  }];
  app.post(base+"part", ...access, (req,res,next) => {
    const length = Number(req.get("Content-Length"));
    if (!req.is("application/octet-stream") || req.get("Content-Encoding") ||
        !Number.isSafeInteger(length) || length<1 || length>part)
      return res.sendStatus(413);
    next();
  }, express.raw({type:"application/octet-stream",limit:part,inflate:false}),
  security.guard, ...access, async (req,res) => {
    const s = req.transfer;
    const offset = Number(req.get("X-BC-Offset"));
    if (!Number.isSafeInteger(offset) || offset<0 || offset>=s.bytes ||
        !Buffer.isBuffer(req.body) || req.body.length!==Math.min(part,s.bytes-offset))
      return res.sendStatus(400);
    const digest = createHash("sha256").update(req.body).digest("hex");
    if (offset === s.previous && digest === s.digest)
      return res.json({offset:s.offset});
    if (offset !== s.offset) return res.sendStatus(409);
    clearTimeout(s.timer);
    s.locked = true;
    try {
      const fd = await open(s.path,"r+");
      try {
        if ((await fd.stat()).size !== offset) throw Error();
        let n = 0;
        while (n < req.body.length) {
          const { bytesWritten } = await fd.write(req.body,n,req.body.length-n,offset+n);
          if (!bytesWritten) throw Error();
          n += bytesWritten;
        }
      } finally { await fd.close(); }
      s.previous = offset;
      s.digest = digest;
      s.offset += req.body.length;
      idle(s);
      res.json({offset:s.offset});
    } catch {
      await dispose(s);
      res.sendStatus(422);
    }
  });
  app.post(base+"cancel", ...access, async (req,res) => {
    req.transfer.locked = true;
    await dispose(req.transfer);
    res.sendStatus(204);
  });
  app.post(base+"finish", ...access, async (req,res) => {
    const s = req.transfer;
    if (s.offset !== s.bytes) return res.sendStatus(409);
    s.locked = true;
    clearTimeout(s.timer);
    let result;
    try {
      await space(s.work, s.bytes*2);
      result = await verify(s);
    } catch {
      await dispose(s);
      return res.sendStatus(422);
    }
    await dispose(s);
    res.json(result);
  });
}
