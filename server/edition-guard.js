// The edition is fixed by the artifact. Never convert a shop implicitly at startup.
export function checkEdition(db, expected, initialize = false) {
  const exists = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='shop_edition'",
    )
    .get();
  if (!exists && initialize) {
    // An unmarked existing shop belongs to the original public line.
    if (
      expected !== "Bancarella" &&
      db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table'").get()
    )
      throw Error("Explicit migration of an offline copy required");
    db.transaction(() => {
      db.exec(
        "CREATE TABLE IF NOT EXISTS shop_edition(id INTEGER PRIMARY KEY CHECK(id=1), edition TEXT NOT NULL)",
      );
      db.prepare("INSERT OR IGNORE INTO shop_edition VALUES(1,?)").run(
        expected,
      );
    }).immediate();
  }
  if (
    db.prepare("SELECT edition FROM shop_edition WHERE id=1").pluck().get() !==
    expected
  )
    throw Error("Database belongs to a different edition");
}
