// Private entry point for scripts/preview.mjs. Create a fresh DB before importing db.js.
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import sharp from "sharp";

const work = process.env.BANCARELLA_PREVIEW_DIR;
assert(work && basename(work).startsWith("bancarella-preview-")
  && realpathSync(join(work, "server")) === realpathSync(import.meta.dirname),
  "Avvia con node scripts/preview.mjs");
const dir = mkdtempSync(join(work, "synthetic-"));
const host = "127.0.0.1";
Object.assign(process.env, {
  NODE_ENV: "production", PREVIEW_MODE: "true", HOST: host, PORT: "0",
  DB_FILE: join(dir, "preview.sqlite"), DOTENV_CONFIG_PATH: "/dev/null",
  ADMIN_PIN: randomBytes(16).toString("hex"), SESSION_SECRET: randomBytes(32).toString("hex"),
  ENABLE_WEBHOOKS: "false", SMTP_ENABLED: "false", ONCHAIN_ENABLED: "false",
  LIGHTNING_PAYMENT_PROVIDER: "lnurl", LNURL_LIGHTNING_ADDRESS: "preview@example.invalid"
});
const { Products, Settings } = await import("./db.js");
const samples = [
  ["01", 100, 40, "for_sale", "#29495a", "#e7b77a"],
  ["02", 50, 50, "for_sale", "#a24f36", "#ead2b1"],
  ["03", 40, 60, "for_sale", "#466558", "#d9c890"],
  ["04", 60, 60, "sold", "#4b536b", "#dd9e75"],
  ["05", 35, 55, "gifted", "#784538", "#e9c776"],
  ["06", 90, 40, "personal_collection", "#365366", "#b8c5bb"],
  ["07", 50, 50, "unclassified", "#695674", "#ded4c8"],
  ["08", 50, 50, "hidden", "#554b41", "#c5bdab"]
];
const ids = [];
for (const [number, width, height, status, ink, light] of samples) {
  const x = 20 + Number(number) * 7;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * 16}" height="${height * 16}"
    viewBox="0 0 100 100" preserveAspectRatio="none">
    <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${ink}"/>
    <stop offset=".68" stop-color="${light}"/></linearGradient></defs>
    <rect width="100" height="100" fill="url(#sky)"/>
    <ellipse cx="${x}" cy="48" rx="${10*height/width}" ry="10" fill="#fff1d2"/>
    <path d="M0 56 Q24 49 50 62 T100 56 V100 H0Z" fill="${ink}" opacity=".57"/>
    <path d="M0 75 Q50 ${x} 100 69 V100 H0Z" fill="${ink}"/>
    <path d="M0 82 L100 74 V100 H0Z" fill="#16292c" opacity=".7"/>
    </svg>`;
  const image = await sharp(Buffer.from(svg)).webp({ quality: 90 }).toBuffer();
  const product = Products.create({
    title: "Demo " + number, description: "Immagine di prova · Sample image",
    widthCm: width, heightCm: height, priceSats: Number(number) * 10000,
    images: ["data:image/webp;base64," + image.toString("base64")],
    artworkStatus: status === "hidden" ? "for_sale" : status
  });
  if (status === "hidden") Products.update(product.id, { hidden: true });
  ids.push(product.id);
}
Settings.setAll({
  storeName: "IsolabellArt · Demo", logo: "data:image/webp;base64," +
    readFileSync(join(work, "client/public/bancarella/isolabellart-logo.webp")).toString("base64"),
  heroEyebrow: "Local preview · Sample catalogue", heroEyebrowIt: "Anteprima locale · Catalogo di prova",
  contactNote: "Demo · No real orders", contactNoteIt: "Demo · Nessun ordine reale",
  featuredProductId: ids[1], featuredProductId2: ids[2], homepageThoughtsEnabled: false
});

const { server } = await import("./index.js");
if (!server.listening) await once(server, "listening");
const address = server.address();
assert.equal(address.address, host);
const url = "http://" + host + ":" + address.port;
const get = path => fetch(url + path, { signal: AbortSignal.timeout(6000) });
assert.equal((await (await get("/api/health")).json()).ok, true);
const products = await (await get("/api/products")).json();
assert.equal(products.length, 7);
assert(!products.some(p => p.id === ids[7]));
assert(products.filter(p => p.artworkStatus !== "for_sale").every(p => p.priceSats == null));
for (const path of ["/api/admin/settings", "/.well-known/nostr.json", "/api/payments/config"]) {
  assert.equal((await get(path)).status, 403);
}
assert.equal((await get("/")).status, 200);
console.log("\nBancarella · Anteprima locale pronta → " + url);
console.log("Catalogo dimostrativo. Per chiudere premi Ctrl+C.\n");
if (process.platform === "darwin") spawnSync("/usr/bin/open", [url], { timeout: 5000 });
