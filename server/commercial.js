// A display-only delegation embedded in the offline-signed Free catalogue.
import {createPublicKey,verify} from "node:crypto";
const guard=value=>{if(!value)throw Error("Invalid commercial notice")};
export function publicNoticeKey(pem,roots){
 guard(typeof pem==="string"&&pem.startsWith("-----BEGIN PUBLIC KEY-----"));
 const key=createPublicKey(pem);
 const canonical=k=>k.export({format:"pem",type:"spki"});
 guard(key.asymmetricKeyType==="ed25519"&&canonical(key)===pem);
 guard(!roots.some(root=>canonical(createPublicKey(root))===pem));
 return key;
}
export function verifyNotice(envelope,key,origin,now=Date.now()){
 const {signed,signature}=envelope;
 guard(Object.keys(envelope).length===2&&typeof signed==="string"&&signed.length<=1024);
 guard(typeof signature==="string"&&/^[A-Za-z0-9+/]{86}==$/.test(signature));
 guard(verify(null,Buffer.from(signed),key,Buffer.from(signature,"base64")));
 const {id,origin:host,revision,issued,expires,visible}=JSON.parse(signed);
 guard(id==="bc-offer-v1"&&host===origin&&new URL(host).protocol==="https:"&&new URL(host).origin===host);
 guard(Number.isSafeInteger(revision)&&revision>0&&typeof visible==="boolean");
 guard(Number.isSafeInteger(issued)&&Number.isSafeInteger(expires)&&issued<=now&&expires>now&&expires-issued<=7*86400000);
 guard(signed===JSON.stringify({id,origin,revision,issued,expires,visible}));
 return {revision,issued,expires,visible};
}
export async function readNotice(url){
 const r=await fetch(url,{redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(4000)});
 guard(r.status===200);
 let size=0;const chunks=[];
 for await(const b of r.body){guard((size+=b.length)<=2048);chunks.push(b)}
 return JSON.parse(Buffer.concat(chunks));
}
