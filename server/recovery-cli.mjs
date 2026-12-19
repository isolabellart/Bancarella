import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { homedir } from "node:os";
import { join, resolve, dirname } from "node:path";
import {
  readFile,
  lstat,
  realpath,
  mkdtemp,
  rename,
  rm,
} from "node:fs/promises";
import Database from "better-sqlite3";
import { edition } from "./edition.js";
import { checkEdition } from "./edition-guard.js";
import {
  makePinHash,
  enrollment,
  checkTotp,
  vault,
  rotateFactor,
  audit,
} from "./admin-security.js";
import { privateRoot } from "./recovery-routes.js";
import { backup, restore, config as safeConfig } from "./recovery.js";
process.umask(0o077);
const [action, file] = process.argv.slice(2);
const terminal = process.stdin.isTTY && process.stdout.isTTY;
function ensure(ok) {
  if (!ok) throw Error();
}
async function prompt(label) {
  ensure(terminal);
  const sink = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const rl = createInterface({
    input: process.stdin,
    output: sink,
    terminal: true,
    historySize: 0,
  });
  process.stdout.write(label + " > ");
  try {
    return await rl.question("");
  } finally {
    rl.close();
    process.stdout.write("\n");
  }
}
async function owner(path) {
  const st = await lstat(path);
  ensure(
    st.uid === process.getuid() &&
      st.isFile() &&
      !(st.mode & 0o077) &&
      st.nlink === 1,
  );
}
async function run() {
  ensure(terminal && process.getuid() !== 0);
  if (action === "hash") {
    const password = await prompt("New Admin password");
    ensure(password === (await prompt("Repeat")));
    console.log("ADMIN_PIN_HASH=" + (await makePinHash(password)));
    return;
  }
  ensure(file);
  const root = await privateRoot(
    join(await realpath(homedir()), ".bancarella-recovery"),
  );
  if (["verify", "stage"].includes(action)) {
    const result = await restore(
      resolve(file),
      root,
      await prompt("Backup passphrase"),
      { stage: action === "stage" },
    );
    console.log(
      "Verified",
      result.utc,
      result.bytes,
      result.stage ? join(root, result.stage) : "",
    );
    return;
  }
  ensure(["inspect", "reconcile", "replace-factor","replace-password"].includes(action));
  const config = resolve(file);
  await owner(config);
  const e = safeConfig(await readFile(config));
  ensure(e.DB_FILE && e.SESSION_SECRET?.length >= 32);
  const target = resolve(import.meta.dirname, e.DB_FILE);
  await owner(target);
  if (action === "inspect" || action === "reconcile") {
    ensure(
      dirname(dirname(config)) === root &&
        target === join(dirname(config), "shop.db"),
    );
  }
  const db = new Database(target, {
    fileMustExist: true,
    readonly: action === "inspect",
  });
  try {
    db.pragma("trusted_schema = OFF");
    checkEdition(db, edition);
    ensure(
      db.pragma("integrity_check", { simple: true }) === "ok" &&
        !db.pragma("foreign_key_check").length,
    );
    const state = db
      .prepare("SELECT hold FROM recovery_state WHERE id=1")
      .get();
    const factor = db
      .prepare("SELECT cipher FROM admin_state WHERE id=1")
      .get();
    const box = vault(e.ADMIN_TOTP_KEY || e.SESSION_SECRET);
    if (factor.cipher) box.open(factor.cipher);
    const unresolved = db
      .prepare(
        "SELECT count(*) FROM orders WHERE status IN ('PENDING','PAYMENT_REVIEW')",
      )
      .pluck()
      .get();
    const held = db
      .prepare("SELECT count(*) FROM order_delivery WHERE state='held'")
      .pluck()
      .get();
    console.log(
      "SQLite OK · unresolved orders",
      unresolved,
      "· suspended deliveries",
      held,
      "· MFA",
      !!factor.cipher,
      "· locked",
      !!state.hold,
    );
    if (action === "inspect") return;
    ensure(
      (await prompt("Type OFFLINE after stopping all writers")) === "OFFLINE",
    );
    if (action === "reconcile") {
      ensure(state.hold && !unresolved);
      ensure(
        (await prompt(
          "After wallet, invoice, stock, XPUB gap, provider and DNS review type RECONCILED",
        )) === "RECONCILED",
      );
    } else if(action==="replace-factor")ensure(factor.cipher);
    // Operator-only changes are preceded by a verified, independently encrypted snapshot.
    process.env.DOTENV_CONFIG_PATH = config;
    Object.assign(process.env, e);
    const pass = await prompt("New pre-change backup passphrase");
    ensure(pass === (await prompt("Repeat")));
    const work = await mkdtemp(join(root, "work-"));
    try {
      const archive = await backup(db, work, pass);
      await restore(archive, work, pass);
      const saved = join(
        root,
        "before-" + action + "-" + Date.now() + ".bcbak",
      );
      await rename(archive, saved);
      console.log("Verified backup", saved);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
    if (action === "reconcile") {
      if (factor.cipher)
        ensure(
          checkTotp(box.open(factor.cipher), await prompt("TOTP"), null) !==
            null,
        );
      db.transaction(() => {
        ensure(
          !db
            .prepare(
              "SELECT 1 FROM orders WHERE status IN ('PENDING','PAYMENT_REVIEW')",
            )
            .get(),
        );
        db.exec("DELETE FROM admin_sessions; UPDATE recovery_state SET hold=0");
        audit(db, "reconciled");
      }).immediate();
      console.log(
        "Quarantine lifted. No service started. Historical notifications remain suspended.",
      );
    } else if(action==="replace-password"){
      let step;
      if(factor.cipher){
        const last=db.prepare("SELECT last FROM admin_state WHERE id=1").pluck().get();
        step=checkTotp(box.open(factor.cipher),await prompt("Fresh TOTP"),last);
        ensure(step!==null);
      }
      const password=await prompt("New Admin password");
      ensure(password===password.trim()&&password===(await prompt("Repeat")));
      const encoded=await makePinHash(password);
      db.transaction(()=>{
        db.exec("CREATE TABLE IF NOT EXISTS admin_password(id INTEGER PRIMARY KEY CHECK(id=1),encoded TEXT NOT NULL)");
        db.prepare("INSERT OR REPLACE INTO admin_password VALUES(1,?)").run(encoded);
        if(factor.cipher)db.prepare("UPDATE admin_state SET last=? WHERE id=1").run(step);
        db.exec("DELETE FROM admin_sessions");
        audit(db,"local-password-change");
      }).immediate();
      console.log("First factor replaced. Sessions revoked. MFA preserved.");
    } else {
      const fresh = enrollment("Admin");
      console.log(
        "Offline setup only. Record the new TOTP key and recovery codes privately.",
      );
      console.log(fresh.secret, ...fresh.codes);
      const step = checkTotp(fresh.secret, await prompt("New TOTP"), null);
      ensure(
        step !== null &&
          (await prompt(
            "Type SAVED to replace the factor and revoke sessions",
          )) === "SAVED",
      );
      db.transaction(() => {
        rotateFactor(db, box.seal(fresh.secret), step, fresh.codes);
        audit(db, "local-reenrollment");
      }).immediate();
      console.log("Factor replaced");
    }
  } finally {
    db.close();
  }
}
run().catch(() => {
  console.error(
    "Stopped. Check local ownership, integrity, reconciliation and credentials.",
  );
  process.exitCode = 1;
});
