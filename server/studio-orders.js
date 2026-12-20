// Mounted only by the loopback Studio launcher. No external delivery adapters.
import { createHash, randomUUID } from "node:crypto";
export function studioOrders(db, Orders) {
  db.exec(`CREATE TABLE IF NOT EXISTS studio_requests(
    token TEXT PRIMARY KEY, digest TEXT NOT NULL, orderId TEXT UNIQUE REFERENCES orders(id));
    CREATE TABLE IF NOT EXISTS studio_outbox(
      orderId TEXT REFERENCES orders(id), status TEXT, channel TEXT,
      PRIMARY KEY(orderId,status,channel));
    CREATE TABLE IF NOT EXISTS studio_breakdowns(orderId TEXT PRIMARY KEY REFERENCES orders(id),detail TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS studio_payment_details(
      orderId TEXT PRIMARY KEY REFERENCES orders(id), minor INTEGER NOT NULL, currency TEXT NOT NULL);`);
  function record(order) {
    for (const channel of ["email","nostr","ntfy"])
      db.prepare("INSERT OR IGNORE INTO studio_outbox VALUES(?,?,?)").run(order.id, order.status, channel);
    return order;
  }
  function lookup({ token,digest }) {
    const row=db.prepare("SELECT * FROM studio_requests WHERE token=?").get(token);
    if (!row) return null;
    if (row.digest!==digest) throw Error("REQUEST_CONFLICT");
    return Orders.get(row.orderId);
  }
  function request(req) {
    const token=req.get("Idempotency-Key");
    if (!/^[a-f0-9-]{36}$/.test(token||"")) throw Error("Missing request ID");
    return {token,digest:createHash("sha256").update(JSON.stringify([req.session.cid,req.body])).digest("hex")};
  }
  const details=order=>order.paymentMethod==="fiat"?{method:"Fiat · Studio",simulation:true,...JSON.parse(db.prepare("SELECT detail FROM studio_breakdowns WHERE orderId=?").pluck().get(order.id)||"{}"),...db.prepare("SELECT minor,currency FROM studio_payment_details WHERE orderId=?").get(order.id)}:null;
  const pay=db.transaction((key, payload, payment)=>{
    const existing=lookup(key);
    if (existing) return existing;
    const hash="studio-"+randomUUID();
    const order=Orders.reserve({...payload,paymentHash:hash});
    if(payload.paymentMethod==="fiat"){
      if(!Number.isSafeInteger(payment?.minor)||payment.minor<=0||payment.currency!=="EUR")throw Error("Invalid simulated quote");
      if(payment.lines)db.prepare("INSERT INTO studio_breakdowns VALUES(?,?)").run(order.id,JSON.stringify(payment));
      db.prepare("INSERT INTO studio_payment_details VALUES(?,?,?)").run(order.id,payment.minor,payment.currency);
    }
    const result=Orders.markPaidByHash(hash);
    if (result?.status!=="PAID" || result.id!==order.id) throw Error("Settlement refused");
    db.prepare("INSERT INTO studio_requests VALUES(?,?,?)").run(key.token,key.digest,result.id);
    return record(result);
  });
  const advance=db.transaction((id,status,extras)=>{
    const current=Orders.get(id);
    if(!current || !db.prepare("SELECT 1 FROM studio_requests WHERE orderId=?").get(id)) throw Error("Unknown simulation");
    if(current.status===status) return current;
    if(!["PAID","PREPARATION"].includes(current.status)||!["PREPARATION","SHIPPED"].includes(status)) throw Error("Invalid transition");
    return record(Orders.setStatus(id,status,extras));
  });
  return {request,lookup,details,pay:pay.immediate,advance:advance.immediate};
}
