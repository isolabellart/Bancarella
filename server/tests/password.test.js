import {it,expect} from "vitest";
import request from "supertest";
it("replaces the first factor and invalidates every session",async()=>{
 const {app}=await import("../index.js"),{db}=await import("../db.js");
 const a=request.agent(app),b=request.agent(app),pin=process.env.ADMIN_PIN,login="/api/admin/login",path="/api/admin/security";
 for(const agent of [a,b])await agent.post(login).send({pin}).expect(200);
 const {csrf}=(await a.get(path)).body;
 const send=newPassword=>a.post(path+"/password").set("X-BC-CSRF",csrf).send({pin,newPassword});
 await send("short").expect(400);
 const next="synthetic replacement only";
 await send(next).expect(200);
 expect(db.prepare("SELECT encoded FROM admin_password").pluck().get()).not.toContain(next);
 for(const agent of [a,b])await agent.get(path).expect(401);
 await b.post(login).send({pin}).expect(401);
 await b.post(login).send({pin:next}).expect(200);
},15000);
