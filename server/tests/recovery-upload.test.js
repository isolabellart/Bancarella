import { it, expect } from "vitest";
import request from "supertest";
import { mkdtemp, rm, readdir, realpath } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { TOTP } from "otpauth";
import { rotateFactor, vault } from "../admin-security.js";

it("binds parts to a reauthenticated session and one action, resumes after a lost ack and stages only a verified copy", async()=>{
  const home=await mkdtemp(join(await realpath(tmpdir()),"bc-upload-"));
  const otp=new TOTP(), password=randomBytes(20).toString("hex");
  try {
    Object.assign(process.env,{HOME:home,STUDIO_PRICING:"true",
      ADMIN_TOTP_KEY:randomBytes(32).toString("hex"), SESSION_SECRET:randomBytes(32).toString("hex")});
    const {app}=await import("../index.js"), {db}=await import("../db.js");
    const pin=process.env.ADMIN_PIN, prefix="/api/admin/recovery/";
    db.exec("INSERT INTO zoom_sets VALUES('z','{\"tileCount\":1}',x'01',NULL,NULL);INSERT INTO zoom_tiles VALUES('z',0,0,0,randomblob(1200000))");
    async function login(){
      const a=request.agent(app);
      await a.post("/api/admin/login").send({pin}).expect(200);
      const {body:{csrf}}=await a.get("/api/admin/security").expect(200);
      return (p)=>a.post(prefix+p).set("X-BC-CSRF",csrf);
    }
    const post=await login(), other=await login();
    const {body}=await post("backup").send({pin,password}).expect(200);
    const start={pin,password,bytes:body.length};
    await new Promise(r=>setTimeout(r,2050));
    await post("upload/stage").send({...start,pin:"wrong"}).expect(401);
    await post("upload/stage").send({...start,bytes:0}).expect(400);
    const {body:{id,part}}=await post("upload/stage").send(start).expect(200);
    const upload=(p,agent=post)=>agent("upload/"+p).set("X-BC-Upload",id);
    const put=(n,b)=>upload("part").set("X-BC-Offset",String(n)).type("application/octet-stream").send(b);
    await upload("cancel",other).send({}).expect(404);
    await upload("finish").send({}).expect(409);
    await post("upload/verify").send(start).expect(429);
    await put(part,body.subarray(part)).expect(409);
    await put(0,body).expect(413);
    await put(0,body.subarray(0,part)).expect(200,{offset:part});
    await put(0,body.subarray(0,part)).expect(200,{offset:part});
    await put(0,Buffer.alloc(part)).expect(409);
    await put(part,body.subarray(part)).expect(200,{offset:body.length});
    const staged=await upload("finish").send({}).expect(200);
    expect(staged.body.stage).toMatch(/^restore-/);
    await upload("finish").send({}).expect(404);
    expect(db.prepare("SELECT hold FROM recovery_state").pluck().get()).toBe(0);
    expect(await readdir(join(home,".bancarella-recovery"))).toEqual([staged.body.stage]);
    rotateFactor(db,vault(process.env.ADMIN_TOTP_KEY).seal(otp.secret.base32),0,[]);
    const a=request.agent(app);
    await a.post("/api/admin/login").send({pin}).expect(200);
    const code=otp.generate();
    await a.post("/api/admin/second").send({code}).expect(200);
    const {body:{csrf}}=await a.get("/api/admin/security").expect(200);
    await a.post(prefix+"upload/stage").set("X-BC-CSRF",csrf).send({...start,code}).expect(401);
  } finally {await rm(home,{recursive:true,force:true});}
},30000);
