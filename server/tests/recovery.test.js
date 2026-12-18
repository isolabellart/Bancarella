import { it, expect } from "vitest";
import Database from "better-sqlite3";
import {
  mkdtemp,
  readFile,
  writeFile,
  rename,
  stat,
  symlink,
  link,
  rm,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { parse } from "dotenv";
import { TOTP } from "otpauth";
import {
  securityTables,
  vault,
  rotateFactor,
  checkTotp,
} from "../admin-security.js";
import { backup, restore, space } from "../recovery.js";
import { freshDb } from "./helpers.js";

it("recovers a WAL shop without its source, keeps TOTP, discards sessions and stale codes, fails closed", async () => {
  const root = await mkdtemp(join(tmpdir(), "bancarella-test-"));
  const password = randomBytes(24).toString("hex");
  const data = join(root, "source"),
    out = join(root, "offsite");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(data);
  const { db, Orders, Products, allocateNextXpubIndex } = await freshDb();
  try {
    securityTables(db);
    db.pragma("journal_mode=WAL");
    process.env.SESSION_SECRET = randomBytes(32).toString("hex");
    process.env.DOTENV_CONFIG_PATH = join(data, ".env");
    process.env.LND_TLS_CERT_PATH = join(data, "tls.cert");
    await writeFile(process.env.LND_TLS_CERT_PATH, "test-cert");
    await writeFile(
      process.env.DOTENV_CONFIG_PATH,
      ["SESSION_SECRET", "ADMIN_PIN", "DB_FILE", "LND_TLS_CERT_PATH"]
        .map((k) => k + "=" + process.env[k])
        .join("\n"),
    );
    const otp = new TOTP(),
      box = vault(process.env.SESSION_SECRET);
    rotateFactor(db, box.seal(otp.secret.base32), 0, [
      randomBytes(16).toString("hex"),
    ]);
    db.exec("INSERT INTO admin_sessions VALUES(1,'old',1,2,1)");
    const p = Products.create({
      title: "Oil",
      images: [],
      priceSats: 500,
      descriptionTranslations: { it: "Olio" },
    });
    Orders.create({
      items: [{ productId: p.id, qty: 1 }],
      subtotalSats: 500,
      totalSats: 500,
      shippingSats: 0,
      paymentMethod: "onchain",
      onchainProvider: "xpub",
      xpubIndex: allocateNextXpubIndex(),
    });
    db.exec(
      "INSERT INTO zoom_sets VALUES('z','{\"tileCount\":1}',x'01',NULL,NULL);INSERT INTO zoom_tiles VALUES('z',0,0,0,randomblob(1048576))",
    );
    const f = await backup(db, root, password);
    await rename(f, out);
    db.close();
    await rename(process.env.DB_FILE, join(data, "db"));
    await rm(data, { recursive: true });
    const bytes = await readFile(out);
    expect(bytes.includes(Buffer.from(process.env.SESSION_SECRET))).toBe(false);
    expect(bytes.includes(Buffer.from("SQLite format"))).toBe(false);
    const result = await restore(out, root, password, { stage: true });
    const dir = join(root, result.stage),
      env = parse(await readFile(join(dir, ".env")));
    expect((await stat(env.DB_FILE)).mode & 0o777).toBe(0o600);
    expect(await readFile(env.LND_TLS_CERT_PATH, "utf8")).toBe("test-cert");
    const copy = new Database(env.DB_FILE, { readonly: true });
    const one = (sql) => copy.prepare(sql).pluck().get();
    expect(one("SELECT count(*) FROM orders")).toBe(1);
    expect(one("SELECT nextIndex FROM xpub_state")).toBe(1);
    expect(one("SELECT title FROM products")).toBe("Oil");
    expect(one("SELECT length(body) FROM zoom_tiles")).toBe(1048576);
    expect(one("SELECT hold FROM recovery_state")).toBe(1);
    for (const t of ["admin_codes", "admin_sessions"])
      expect(one("SELECT count(*) FROM " + t)).toBe(0);
    expect(
      checkTotp(
        vault(env.SESSION_SECRET).open(one("SELECT cipher FROM admin_state")),
        otp.generate(),
        0,
      ),
    ).toBeTypeOf("number");
    copy.close();
    await expect(restore(out, root, password + "x")).rejects.toThrow();
    await expect(
      restore(out, root, password, { studio: true }),
    ).rejects.toThrow();
    await expect(space(root, Number.MAX_SAFE_INTEGER)).rejects.toThrow();
    await symlink(out, join(root, "link"));
    await expect(restore(join(root, "link"), root, password)).rejects.toThrow();
    await link(out, join(root, "hard"));
    await expect(restore(out, root, password)).rejects.toThrow();
    await rm(join(root, "hard"));
    bytes[bytes.length - 32] ^= 1;
    await writeFile(out, bytes);
    await expect(restore(out, root, password)).rejects.toThrow();
    await writeFile(out, bytes.subarray(0, 200));
    await expect(restore(out, root, password)).rejects.toThrow();
  } finally {
    if (db.open) db.close();
    await rm(root, { recursive: true, force: true });
  }
}, 20000);
