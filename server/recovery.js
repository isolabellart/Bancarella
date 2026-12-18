import { checkEdition } from "./edition-guard.js";
import { edition, afterRecovery } from "./edition.js";
import {
  createHash,
  randomBytes,
  scrypt,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { promisify, isDeepStrictEqual } from "node:util";
import { createReadStream, createWriteStream } from "node:fs";
import {
  open,
  mkdtemp,
  rm,
  writeFile,
  readFile,
  statfs,
  lstat,
  realpath,
} from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import Database from "better-sqlite3";
import { installQueue } from "./order-delivery.js";
import { parse } from "dotenv";
import { vault, audit } from "./admin-security.js";

const MAGIC = Buffer.from("BCBAK001"),
  HEADER = 36,
  TAG = 16;
export const MAX = 8 * 1024 ** 3;
const LIMIT = 1024 ** 2;
export const release = {
  edition,
  version: "recovery-1-dev",
  schema: 1,
  format: 1,
};
const digest = (b) => createHash("sha256").update(b).digest("hex");
function check(value) {
  if (!value) throw Error("Recovery validation failed");
}
async function derive(password, header) {
  check(
    typeof password === "string" &&
      password.length >= 16 &&
      Buffer.byteLength(password) <= 512,
  );
  return promisify(scrypt)(password, header.subarray(8, 24), 32, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 160 * 1024 * 1024,
  });
}
async function regular(file, max = MAX) {
  const st = await lstat(file);
  check(st.isFile() && st.nlink === 1 && st.size > 0 && st.size <= max);
  return st.size;
}
export async function space(dir, needed) {
  const stat = await statfs(dir);
  check(
    needed > 0 &&
      needed < MAX * 3 &&
      stat.bavail * stat.bsize > needed + 64 * LIMIT,
  );
}
export function config(raw) {
  const e = parse(raw);
  check(
    (e.ADMIN_PIN_HASH || e.ADMIN_PIN) && e.SESSION_SECRET?.trim().length >= 32,
  );
  // Disallow runtime injection and unmodelled file references. Never source this file.
  for (const k of Object.keys(e)) {
    check(
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) &&
        !/^(NODE_OPTIONS|NODE_PATH|PATH|LD_|DYLD_|DOTENV_|BASH_ENV|HOME|SHELL|UV_|OPENSSL_|NODE_EXTRA_CA_CERTS|NODE_TLS_)/i.test(
          k,
        ),
    );
    if (e[k] && /(?:_FILE|_PATH)$/.test(k))
      check(
        ["DB_FILE", "LND_TLS_CERT_PATH", "BTCPAY_WEBHOOK_PATH"].includes(k),
      );
  }
  return e;
}
async function inputs(studio) {
  if (studio) {
    const raw = Buffer.from(
      [
        "NODE_ENV=test",
        "DB_FILE=shop.db",
        "ONCHAIN_ENABLED=false",
        "ENABLE_WEBHOOKS=false",
        "SMTP_ENABLED=false",
        ...["ADMIN_PIN", "ADMIN_TOTP_KEY", "SESSION_SECRET"].map(
          (k) => k + "=" + process.env[k],
        ),
      ].join("\n"),
    );
    return { raw };
  }
  // Production releases may point to a shared configuration symlink. Dereference only
  // this operator-selected path. No pathname in the archive is ever used for extraction.
  const filename = await realpath(process.env.DOTENV_CONFIG_PATH || ".env");
  await regular(filename, 128 * 1024);
  const raw = await readFile(filename),
    e = config(raw);
  for (const key of new Set([
    ...Object.keys(e),
    ...Object.keys(process.env).filter((key) =>
      /^(?:ADMIN_|SESSION_SECRET|DB_FILE|SHOP_NOSTR_|NOSTR_|LNURL_|ONCHAIN_|SMTP_|NTFY_|LND_|BTCPAY_|BLINK_|NWC_|LIGHTNING_|OWNER_NOSTR_)/.test(
        key,
      ),
    ),
  ])) {
    check((e[key] ?? "") === (process.env[key] ?? ""));
  }
  let cert;
  if (e.LND_TLS_CERT_PATH) {
    await regular(e.LND_TLS_CERT_PATH, 128 * 1024);
    cert = await readFile(e.LND_TLS_CERT_PATH);
  }
  return { raw, cert };
}
function inventory(db, e) {
  checkEdition(db, edition);
  db.pragma("trusted_schema = OFF");
  check(
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='view' OR upper(sql) LIKE '%VIRTUAL TABLE%' OR (type='trigger' AND name NOT IN ('dm_new','dm_change'))",
      )
      .get(),
  );
  check(
    db.pragma("integrity_check", { simple: true }) === "ok" &&
      !db.pragma("foreign_key_check").length,
  );
  // Compare trigger bodies against the compatible software, not the uploaded manifest.
  const trusted = new Database(":memory:");
  try {
    trusted.exec(
      "CREATE TABLE orders(id TEXT PRIMARY KEY, status TEXT, clientId TEXT, contactNostr TEXT)",
    );
    installQueue(trusted);
    const triggers = (sql) =>
      sql
        .prepare(
          "SELECT sql FROM sqlite_schema WHERE type='trigger' ORDER BY name",
        )
        .pluck()
        .all();
    check(isDeepStrictEqual(triggers(db), triggers(trusted)));
  } finally {
    trusted.close();
  }
  const tables = db
    .prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name")
    .pluck()
    .all();
  const counts = {};
  for (const name of tables) {
    check(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name));
    counts[name] = db
      .prepare('SELECT count(*) FROM "' + name + '"')
      .pluck()
      .get();
  }
  for (const t of [
    "products",
    "orders",
    "settings",
    "product_images",
    "zoom_sets",
    "zoom_tiles",
    "admin_state",
    "admin_sessions",
    "admin_codes",
    "recovery_state",
    "order_delivery",
    "xpub_state",
  ])
    check(Object.hasOwn(counts, t));
  const next = db
    .prepare("SELECT nextIndex FROM xpub_state WHERE id=1")
    .pluck()
    .get();
  check(Number.isSafeInteger(next) && next >= 0);
  check(
    !db
      .prepare(
        "SELECT 1 FROM orders WHERE onchainProvider='xpub' AND xpubIndex>=?",
      )
      .get(next),
  );
  check(
    !db
      .prepare(
        "SELECT 1 FROM product_images i LEFT JOIN products p ON p.id=i.productId WHERE p.id IS NULL",
      )
      .get(),
  );
  for (const z of db.prepare("SELECT id,manifest FROM zoom_sets").iterate()) {
    check(
      JSON.parse(z.manifest).tileCount ===
        db
          .prepare("SELECT count(*) FROM zoom_tiles WHERE id=?")
          .pluck()
          .get(z.id),
    );
  }
  const factor = db.prepare("SELECT * FROM admin_state WHERE id=1").get();
  check(factor);
  if (factor.cipher)
    vault(e.ADMIN_TOTP_KEY || e.SESSION_SECRET).open(factor.cipher);
  return {
    counts,
    schemaHash: digest(
      JSON.stringify(
        db.prepare("SELECT sql FROM sqlite_schema ORDER BY type,name").all(),
      ),
    ),
    next,
    statuses: db
      .prepare(
        "SELECT status,count(*) n FROM orders GROUP BY status ORDER BY status",
      )
      .all(),
  };
}
async function checksum(path) {
  const h = createHash("sha256");
  for await (const b of createReadStream(path)) h.update(b);
  return h.digest("hex");
}
export async function backup(db, work, password, studio = false) {
  const snapshot = join(work, "snapshot"),
    out = join(work, "export.bcbak");
  const header = Buffer.concat([MAGIC, randomBytes(28)]);
  const key = await derive(password, header);
  try {
    const before = await inputs(studio),
      e = config(before.raw);
    const estimated =
      db.pragma("page_count", { simple: true }) *
      db.pragma("page_size", { simple: true });
    check(estimated < MAX - LIMIT);
    await space(work, estimated * 2 + LIMIT);
    const deadline = Date.now() + 180000;
    await db.backup(snapshot, {
      progress: ({ totalPages }) => {
        check(
          Date.now() < deadline &&
            totalPages * db.pragma("page_size", { simple: true }) < MAX - LIMIT,
        );
        return 256;
      },
    });
    check(isDeepStrictEqual(before, await inputs(studio)));
    const size = await regular(snapshot, MAX - LIMIT);
    const copy = new Database(snapshot, { readonly: true });
    let info;
    try {
      info = inventory(copy, e);
    } finally {
      copy.close();
    }
    const files = { "shop.db": { size, sha256: await checksum(snapshot) } };
    for (const [name, bytes] of [
      [".env", before.raw],
      ["lnd.cert", before.cert],
    ])
      if (bytes)
        files[name] = {
          size: bytes.length,
          sha256: digest(bytes),
          data: bytes.toString("base64"),
        };
    const manifest = Buffer.from(
      JSON.stringify({
        ...release,
        studio,
        utc: new Date().toISOString(),
        files,
        info,
        extensions: [],
        requires: "Compatible software, passphrase, offline reconciliation",
      }),
    );
    check(manifest.length < LIMIT);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(manifest.length);
    const cipher = createCipheriv("aes-256-gcm", key, header.subarray(24));
    cipher.setAAD(header);
    async function* encrypt() {
      yield header;
      yield cipher.update(length);
      yield cipher.update(manifest);
      for await (const b of createReadStream(snapshot)) yield cipher.update(b);
      yield cipher.final();
      yield cipher.getAuthTag();
    }
    await pipeline(
      encrypt(),
      createWriteStream(out, { flags: "wx", mode: 0o600 }),
    );
    return out;
  } finally {
    key.fill(0);
    await rm(snapshot, { force: true });
  }
}
async function exact(file, n, offset) {
  const b = Buffer.alloc(n);
  check((await file.read(b, 0, n, offset)).bytesRead === n);
  return b;
}
export async function restore(
  file,
  parent,
  password,
  { stage = false, studio = false } = {},
) {
  const size = await regular(file);
  check(size > HEADER + TAG + 4);
  await space(parent, size * 2);
  const dir = await mkdtemp(join(parent, "restore-"));
  const plain = join(dir, "unverified"),
    target = join(dir, "shop.db");
  let keep = false;
  try {
    const input = await open(file, "r");
    try {
      const header = await exact(input, HEADER, 0);
      check(header.subarray(0, 8).equals(MAGIC));
      const key = await derive(password, header);
      const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        header.subarray(24),
      );
      key.fill(0);
      decipher.setAAD(header);
      decipher.setAuthTag(await exact(input, TAG, size - TAG));
      await pipeline(
        input.createReadStream({
          start: HEADER,
          end: size - TAG - 1,
          autoClose: false,
        }),
        decipher,
        createWriteStream(plain, { flags: "wx", mode: 0o600 }),
      );
    } finally {
      await input.close();
    }
    // Never parse a byte until GCM authentication succeeds.
    const stream = await open(plain, "r");
    let m, n;
    try {
      n = (await exact(stream, 4, 0)).readUInt32BE();
      check(n < LIMIT);
      m = JSON.parse(await exact(stream, n, 4));
    } finally {
      await stream.close();
    }
    check(
      Object.keys(release).every((k) => release[k] === m[k]) &&
        studio === m.studio &&
        m.extensions?.length === 0,
    );
    const names = Object.keys(m.files).sort();
    check(
      names.join(",") === ".env,shop.db" ||
        names.join(",") === ".env,lnd.cert,shop.db",
    );
    check(m.files["shop.db"].size === size - HEADER - TAG - 4 - n);
    await pipeline(
      createReadStream(plain, { start: 4 + n }),
      createWriteStream(target, { flags: "wx", mode: 0o600 }),
    );
    check((await checksum(target)) === m.files["shop.db"].sha256);
    await rm(plain);
    function bytes(name) {
      const f = m.files[name],
        b = Buffer.from(f.data, "base64");
      check(b.length === f.size && digest(b) === f.sha256);
      return b;
    }
    const raw = bytes(".env"),
      e = config(raw);
    check(!!e.LND_TLS_CERT_PATH === names.includes("lnd.cert"));
    const cert = e.LND_TLS_CERT_PATH ? bytes("lnd.cert") : null;
    const copy = new Database(target, { fileMustExist: true });
    try {
      check(isDeepStrictEqual(inventory(copy, e), m.info));
      if (stage) {
        copy.pragma("journal_mode = DELETE");
        copy
          .transaction(() => {
            copy.exec(`UPDATE recovery_state SET hold=1;
         DELETE FROM admin_sessions; DELETE FROM admin_codes;
         UPDATE order_delivery SET state='held',lease=NULL WHERE state NOT IN ('accepted','failed','copy_failed')`);
            if (
              copy
                .prepare(
                  "SELECT 1 FROM sqlite_schema WHERE name='adoption_consent'",
                )
                .get()
            )
              copy.exec("UPDATE adoption_consent SET active=0,due=NULL");
            if (
              copy
                .prepare(
                  "SELECT 1 FROM sqlite_schema WHERE name='digital_purchases'",
                )
                .get()
            )
              copy.exec("UPDATE digital_purchases SET token=NULL,expires=NULL");
            afterRecovery(copy);
            audit(copy, "restored");
          })
          .immediate();
        check(copy.pragma("integrity_check", { simple: true }) === "ok");
      }
    } finally {
      copy.close();
    }
    if (stage) {
      if (cert)
        await writeFile(join(dir, "lnd.cert"), cert, {
          mode: 0o600,
          flag: "wx",
        });
      // Paths are generated on the destination. Never resolve a path from the uploaded file.
      const adjusted = Buffer.concat([
        raw,
        Buffer.from(
          "\nDB_FILE=" +
            JSON.stringify(target) +
            "\n" +
            (cert
              ? "LND_TLS_CERT_PATH=" +
                JSON.stringify(join(dir, "lnd.cert")) +
                "\n"
              : ""),
        ),
      ]);
      check(config(adjusted).DB_FILE === target);
      await writeFile(join(dir, ".env"), adjusted, { mode: 0o600, flag: "wx" });
      keep = true;
    }
    return {
      utc: m.utc,
      bytes: size,
      ...release,
      stage: stage ? basename(dir) : null,
    };
  } finally {
    if (!keep) await rm(dir, { recursive: true, force: true });
  }
}
