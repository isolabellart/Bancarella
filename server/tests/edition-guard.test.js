import { it, expect } from "vitest";
import Database from "better-sqlite3";
import { checkEdition } from "../edition-guard.js";
import { config } from "../recovery.js";

it("requires a deliberate conversion on a copy, including for legacy stores", () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE orders(id INTEGER)");
  expect(() => checkEdition(db, "other", true)).toThrow();
  expect(db.prepare("SELECT name FROM sqlite_schema").pluck().all()).toEqual([
    "orders",
  ]);
  checkEdition(db, "Bancarella", true);
  expect(() => checkEdition(db, "other", true)).toThrow();
  db.exec("DELETE FROM shop_edition");
  expect(() => checkEdition(db, "Bancarella", true)).toThrow();
  db.close();
});
it("validates the offline configuration before using environment paths", () => {
  const raw = "SESSION_SECRET=" + "a".repeat(32) + "\nADMIN_PIN=synthetic\n";
  for (const name of [
    "DOTENV_CONFIG_PATH",
    "NODE_OPTIONS",
    "LD_PRELOAD",
    "OTHER_FILE",
  ])
    expect(() => config(raw + name + "=unsafe")).toThrow();
});
