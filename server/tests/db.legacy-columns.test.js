import { it, expect } from "vitest";
import { freshDb } from "./helpers.js";

it("keeps historical product fields private and unchanged across writes", async () => {
  const { db, Products, ProductNostrPosts } = await freshDb();
  const a = Products.create({ title: "Test", priceSats: 500, images: [] });
  db.exec(`ALTER TABLE products ADD COLUMN legacy1 TEXT;
           ALTER TABLE products ADD COLUMN legacy2 BLOB;
           ALTER TABLE products ADD COLUMN legacy3 INTEGER NOT NULL DEFAULT 7;
           ALTER TABLE products ADD COLUMN legacy4 TEXT;
           UPDATE products SET legacy1='private', legacy2=x'000102', legacy3=44;`);
  const fields = db.prepare("SELECT legacy1, legacy2, legacy3, legacy4 FROM products WHERE id=?");
  const before = fields.get(a.id);
  Products.update(a.id, {title:"Updated", legacy1:"incorrect"});
  ProductNostrPosts.setTeaser(a.id, {content:"teaser"});
  const product = Products.get(a.id);
  expect(product.title).toBe("Updated");
  expect(Object.keys(product).some(k => k.startsWith("legacy"))).toBe(false);
  expect(fields.get(a.id)).toEqual(before);
  const added = Products.create({title:"Other", priceSats: 600, images: []});
  expect(fields.get(added.id).legacy3).toBe(7);
  db.close();
});

it("binds the initial post hash and preserves it across post changes", async () => {
  const { db, Products, ProductNostrPosts } = await freshDb();
  const {id} = Products.create({title:"Fixture", priceSats:500, images:[]});
  const hash = "a".repeat(64);
  const first = ProductNostrPosts.upsert(id, {title:"First", lastContentHash:hash});
  expect(first.lastContentHash).toBe(hash);
  expect(ProductNostrPosts.upsert(id, {title:"Next"}).lastContentHash).toBe(hash);
  const row = db.prepare("SELECT lastContentHash, createdAt, updatedAt FROM product_nostr_posts WHERE productId=?").get(id);
  expect(row.lastContentHash).toBe(hash);
  expect(row.createdAt).toBeGreaterThan(0);
  expect(row.updatedAt).toBeGreaterThanOrEqual(row.createdAt);
  db.close();
});
