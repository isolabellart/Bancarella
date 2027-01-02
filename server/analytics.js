import { requireAdmin } from "./middleware.js";
import { audit } from "./admin-security.js";

const day = 86400000;
const utc = (t) => new Date(t).toISOString().slice(0, 10);
const pages = [
  "home",
  "gallery",
  "about",
  "commissions",
  "cart",
  "checkout",
  "product",
];
const kinds = ["page", "zoom", "add"];
const sources = ["search", "nostr", "social", "unknown", "internal"];
const csv = (s) =>
  '"' +
  String(s)
    .replace(/[\r\n\t]/g, " ")
    .replace(/^(\s*[=+@-])/, "'$1")
    .replaceAll('"', '""') +
  '"';
export function analytics(
  app,
  db,
  security,
  { excluded = false, clock = Date.now, aggregate = false } = {},
) {
  db.exec(`CREATE TABLE IF NOT EXISTS analytics_policy(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER,days INTEGER,since TEXT);
 INSERT OR IGNORE INTO analytics_policy VALUES(1,0,90,NULL);
 CREATE TABLE IF NOT EXISTS analytics_daily(day TEXT,page TEXT,product TEXT,kind TEXT,source TEXT,device TEXT,n INTEGER,
 PRIMARY KEY(day,page,product,kind,source,device)) WITHOUT ROWID;`);
  const demo = excluded && process.env.NODE_ENV==="test" && process.env.STUDIO_PRICING==="true";
  if(demo){
    const sample=db.prepare("INSERT OR IGNORE INTO analytics_daily VALUES(?,?,?,?,?,?,?)");
    db.transaction(()=>{
      const products=db.prepare("SELECT id FROM products WHERE hidden=0 ORDER BY id LIMIT 6").all();
      for(let i=0;i<30;i++)products.forEach(({id},j)=>sample.run(utc(clock()-i*day),"product",id,"page","internal",i%2?"desktop":"mobile",1+(i*7+j*3)%17));
      db.prepare("DELETE FROM analytics_daily WHERE day<?").run(utc(clock()-29*day));
    })();
  }
  const read = () =>
    db.prepare("SELECT enabled,days,since FROM analytics_policy").get();
  let failedBatches = 0, lostEvents = 0;
  let policy = read(),
    minute = 0,
    budget = 0;
  const queue = new Map(),
    seen = new Map();
  const up = db.prepare(
    `INSERT INTO analytics_daily VALUES(?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET n=n+excluded.n`,
  );
  const write = db.transaction((rows) => {
    for (const [key, n] of rows) up.run(...key.split("|"), n);
  });
  function flush() {
    if (!queue.size) return;
    try {
      write(queue);
    } catch {
      // Never retain failed records or log the SQL, identifiers, URL or exception.
      failedBatches++;
      for (const n of queue.values()) lostEvents += n;
      if (failedBatches === 1) console.warn("Local analytics: write failed");
    } finally {
      queue.clear();
    }
  }
  function prune() {
    db.prepare("DELETE FROM analytics_daily WHERE day<?").run(
      utc(clock() - (policy.days - 1) * day),
    );
  }
  if (!excluded && app.locals?.runtimeGate?.managed) {
    app.locals.runtimeGate.every(2000,flush);
    app.locals.runtimeGate.every(3600000,prune,1);
  } else if (!excluded) {
    setInterval(flush, 2000).unref();
    setInterval(() => {
      try {
        prune();
      } catch {}
    }, 3600000).unref();
    prune();
  }
  const active = () => !excluded && !!policy.enabled;
  const valid = db.prepare(
    "SELECT 1 FROM products WHERE id=? AND hidden=0 AND artworkStatus<>'hidden'",
  );
  app.post("/api/local-count", (req, res) => {
    const end = () => res.status(204).end();
    const agent = req.get("user-agent") || "";
    if (
      !active() ||
      req.session?.admin ||
      req.get("DNT") === "1" ||
      req.get("Sec-GPC") === "1" ||
      req.get("Sec-Fetch-Site") !== "same-origin" ||
      /crawler|bot|spider|preview|headless|curl|wget/i.test(agent) ||
      !agent ||
      !req.is("application/json") ||
      !Number.isSafeInteger(Number(req.get("Content-Length"))) ||
      Number(req.get("Content-Length")) > 512
    )
      return end();
    const { page, kind, product = "", source, nonce, consent } = req.body || {};
    if (
      (aggregate ? (req.get("Cookie") || req.get("Authorization") || req.get("Referer") ||
        Object.keys(req.body||{}).some(k=>!["page","kind","product","source"].includes(k))) :
        (consent !== true || typeof nonce !== "string" || !/^[a-f0-9-]{36}$/.test(nonce))) ||
      !pages.includes(page) ||
      !kinds.includes(kind) ||
      !sources.includes(source) ||
      typeof product !== "string" ||
      (page === "product"
        ? !/^[\w-]{1,80}$/.test(product)
        : product !== "" || kind !== "page")
    )
      return end();
    const now = clock();
    if (now >= minute) {
      minute = now + 60000;
      budget = 3000;
      seen.clear();
    }
    if (budget-- <= 0 || (!aggregate && seen.has(nonce)) || queue.size >= 512) return end();
    if (!aggregate) seen.set(nonce, true);
    if (product && !valid.get(product)) return end();
    const device = /Android|Mobile|iPhone/i.test(agent) ? "mobile" : "other";
    const key = [utc(now), page, product, kind, source, device].join("|");
    queue.set(key, (queue.get(key) || 0) + 1);
    end();
  });
  const path = "/api/admin/analytics";
  app.post(path, requireAdmin, security.csrf, (req, res) => {
    const { enabled, days } = req.body || {};
    if (typeof enabled !== "boolean" || ![30, 90, 365, 730].includes(days))
      return res.sendStatus(400);
    queue.clear();
    seen.clear();
    db.prepare(
      "UPDATE analytics_policy SET enabled=?,days=?,since=CASE WHEN ?=1 AND enabled=0 THEN ? ELSE since END",
    ).run(+enabled, days, +enabled, new Date(clock()).toISOString());
    policy = read();
    prune();
    audit(db, "analytics.policy");
    res.json(policy);
  });
  app.post(path + "/reset", security.stepUp("analytics-reset"), (req, res) => {
    if (req.body?.confirm !== "RESET") return res.sendStatus(400);
    queue.clear();
    seen.clear();
    db.exec("DELETE FROM analytics_daily");
    audit(db, "analytics.reset");
    res.json({ ok: true });
  });
  app.get(path, requireAdmin, (req, res) => {
    const { from = utc(clock() - 6 * day), to = utc(clock()) } = req.query;
    if (
      ![from, to].every(
        (v) =>
          typeof v === "string" &&
          /^\d{4}-\d\d-\d\d$/.test(v) &&
          Number.isFinite(Date.parse(v)) &&
          utc(Date.parse(v)) === v,
      ) ||
      from > to ||
      Date.parse(to) - Date.parse(from) >= 730 * day
    )
      return res.sendStatus(400);
    flush();
    const range = "FROM analytics_daily WHERE day BETWEEN ? AND ?";
    const by = (key) =>
      db
        .prepare(
          "SELECT " +
            key +
            " label,sum(n) n " +
            range +
            " AND kind='page' GROUP BY " +
            key +
            " ORDER BY n DESC",
        )
        .all(from, to);
    const products = db
      .prepare(
        `SELECT a.product id,p.title,p.artworkStatus,p.hidden,
      sum(CASE WHEN a.kind='page' THEN n ELSE 0 END) views,
      sum(CASE WHEN a.kind='zoom' THEN n ELSE 0 END) zoom,
      sum(CASE WHEN a.kind='add' THEN n ELSE 0 END) additions
      FROM analytics_daily a LEFT JOIN products p ON p.id=a.product
      WHERE day BETWEEN ? AND ? AND product<>'' GROUP BY a.product ORDER BY views DESC,zoom DESC,id LIMIT 500`,
      )
      .all(from, to);
    if (req.query.csv === "1") {
      const rows = products.filter(p=>!req.query.status||(p.hidden?"hidden":p.artworkStatus)===req.query.status).map((r) =>
        [r.id, r.title || "", r.views, r.zoom, r.additions].map(csv).join(","),
      );
      return res
        .attachment("products.csv")
        .type("text/csv")
        .send(["id,title,views,zoom,additions", ...rows].join("\r\n"));
    }
    res.json({
      policy,
      excluded,demo,aggregate,diagnostics:{failedBatches,lostEvents},
      from,
      to,
      products,
      days: by("day").sort((a, b) => a.label.localeCompare(b.label)),
      pages: by("page"),
      sources: by("source"),
      devices: by("device"),
    });
  });
  return { active, flush, prune, aggregate };
}
