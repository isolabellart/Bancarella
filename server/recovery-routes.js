import { uploads } from "./recovery-upload.js";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import {
  mkdir,
  rename,
  lstat,
  realpath,
  mkdtemp,
  rm,
  readdir,
  open,
} from "node:fs/promises";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { requireAdmin } from "./middleware.js";
import { audit } from "./admin-security.js";
import { space, MAX } from "./recovery.js";
import { Worker } from "node:worker_threads";
function job(workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./recovery-worker.js", import.meta.url),
      { workerData, execArgv: [] },
    );
    let response;
    worker.once("message", (m) => (response = m));
    worker.once("error", () => reject(Error("Worker failed")));
    worker.once("exit", (code) =>
      code === 0 && response
        ? resolve(response)
        : reject(Error("Verification failed")),
    );
  });
}

export async function privateRoot(base) {
  await mkdir(base, { mode: 0o700, recursive: true });
  const st = await lstat(base);
  if (
    !st.isDirectory() ||
    st.mode & 0o077 ||
    st.uid !== process.getuid() ||
    (await realpath(base)) !== base
  )
    throw Error("Unsafe directory");
  return base;
}

// Four-byte network-order length, small JSON credentials, encrypted bundle.
// No passwords in headers, URLs or temp files. Never trust a client filename.
async function receive(req, res, next) {
  if (!req.is("application/octet-stream") || req.headers["content-encoding"])
    return res.sendStatus(415);
  const total = Number(req.get("Content-Length"));
  if (!Number.isSafeInteger(total) || total > MAX + 4096 || total < 5)
    return res.sendStatus(413);
  try {
    const reader = req.iterator({ destroyOnReturn: false });
    let b = Buffer.alloc(0);
    while (b.length < 4 || b.length < 4 + b.readUInt32BE()) {
      if (b.length >= 4 && b.readUInt32BE() > 4096) throw Error();
      const chunk = await reader.next();
      if (chunk.done) throw Error();
      b = Buffer.concat([b, chunk.value]);
    }
    const n = b.readUInt32BE() + 4;
    if (n > 4100) throw Error();
    req.body = JSON.parse(b.subarray(4, n));
    req.bundleBytes = total - n;
    req.bundle = async (path) => {
      const f = await open(path, "wx", 0o600);
      let sum = 0;
      async function append(data) {
        sum += data.length;
        if (sum > MAX || sum > req.bundleBytes) throw Error();
        await f.writeFile(data);
      }
      try {
        await append(b.subarray(n));
        for await (const data of reader) await append(data);
        if (sum !== req.bundleBytes) throw Error();
      } finally {
        await f.close();
      }
    };
    next();
  } catch {
    res.sendStatus(400);
  }
}

export function recoveryRoutes(
  app,
  db,
  security,
  {
    updater,
    studio = false,
    root = join(homedir(), ".bancarella-recovery"),
  } = {},
) {
  const prefix = "/api/admin/recovery/";
  let busy = false,
    last = 0;
  uploads(app, security, {
    root, privateRoot,
    acquire() {
      if (busy || Date.now() - last < 2000) return false;
      busy = true;
      last = Date.now();
      return true;
    },
    release() { busy = false; },
    async verify({action, path, work, password}) {
      try {
        const { result } = await job({action, source:path, work, root, password, studio});
        audit(db, action);
        return result;
      } catch {
        audit(db, "recovery-failed");
        throw Error("Verification failed");
      }
    },
  });
  app.post(prefix + "reminder", requireAdmin, security.csrf, (req, res) => {
    if (![0, 1, 7, 30].includes(req.body?.days)) return res.sendStatus(400);
    db.prepare("UPDATE recovery_state SET reminder=? WHERE id=1").run(
      req.body.days,
    );
    res.json({ ok: true });
  });
  app.post(
    "/api/admin/updates/apply",
    security.stepUp("updates"),
    async (req, res) => {
      if (!updater || busy || Date.now() - last < 2000)
        return res.sendStatus(429);
      const { password, pin } = req.body;
      if (
        typeof password !== "string" ||
        password.length < 16 ||
        password === pin
      )
        return res.sendStatus(400);
      busy = true;
      last = Date.now();
      let work;
      try {
        const answer = await updater.apply(req.body, async () => {
          await privateRoot(resolve(root));
          work = await mkdtemp(join(root, "work-"));
          const { file } = await job({
            action: "backup",
            source: db.name,
            work,
            root: work,
            password,
            studio,
          });
          // recovery-worker has already reopened and verified the encrypted file.
          const snapshot = await open(file,"r+");
          try { await snapshot.sync(); } finally { await snapshot.close(); }
          const dest=join(root,"before-update-"+Date.now()+"-"+randomUUID()+".bcbak");
          await rename(file,dest);
          for (const directory of [root,work]) {
            const fd=await open(directory,"r");
            try { await fd.sync(); } finally { await fd.close(); }
          }
          audit(db, "update-backup");
        });
        res.json(answer);
      } catch {
        res.status(422).json({ error: "Update not applied" });
      } finally {
        if (work)
          await rm(work, { recursive: true, force: true }).catch(() => {});
        busy = false;
      }
    },
  );
  for (const action of ["backup", "verify", "stage"]) {
    app.post(
      prefix + action,
      requireAdmin,
      security.csrf,
      ...(action === "backup" ? [] : [receive]),
      security.stepUp(action),
      async (req, res) => {
        if (busy || Date.now() - last < 2000) return res.sendStatus(429);
        last = Date.now();
        busy = true;
        let work;
        try {
          const password = req.body.password;
          if (
            typeof password !== "string" ||
            password.length < 16 ||
            password === req.body.pin
          )
            return res.sendStatus(400);
          await privateRoot(resolve(root));
          for (const name of await readdir(root)) {
            if (!/^work-[a-zA-Z0-9]{6}$/.test(name)) continue;
            const path = join(root, name),
              st = await lstat(path);
            if (
              st.isDirectory() &&
              st.uid === process.getuid() &&
              Date.now() - st.mtimeMs > 86400000
            )
              await rm(path, { recursive: true, force: true });
          }
          work = await mkdtemp(join(root, "work-"));
          if (action === "backup") {
            const { file, result } = await job({
              action,
              source: db.name,
              work,
              root: work,
              password,
              studio,
            });
            const name =
              "bancarella-backup-" +
              result.utc.replace(/[:.]/g, "-") +
              ".bcbak";
            audit(db, "generated");
            res.set({
              "Content-Length": String(result.bytes),
              "Content-Disposition": 'attachment; filename="' + name + '"',
              "Content-Type": "application/octet-stream",
            });
            await pipeline(createReadStream(file), res);
            db.prepare("UPDATE recovery_state SET lastBackup=? WHERE id=1").run(
              JSON.stringify(result),
            );
          } else {
            await space(work, req.bundleBytes * 3);
            const path = join(work, "input.bcbak");
            await req.bundle(path);
            const { result } = await job({
              action,
              source: path,
              work,
              root,
              password,
              studio,
            });
            audit(db, action);
            res.json(result);
          }
        } catch {
          audit(db, "recovery-failed");
          if (!res.headersSent && !res.destroyed)
            res.status(422).json({ error: "Recovery failed" });
        } finally {
          if (work)
            await rm(work, { recursive: true, force: true }).catch(() => {});
          busy = false;
        }
      },
    );
  }
}
