import fs from "node:fs";
import {generateKeyPairSync,randomBytes,sign,createHash} from "node:crypto";
import {join,resolve} from "node:path";
import {chain,put} from "./release-feed.js";
const dir=resolve(process.argv[2]),old=process.argv[3];
fs.mkdirSync(dir,{mode:0o700});
const pairs=[0,1].map(()=>generateKeyPairSync("ed25519"));
const keys=pairs.map(k=>k.publicKey.export({type:"spki",format:"pem"}));
const signers=pairs.map(({privateKey},i)=>{
 const path=join(dir,"signer-"+i+".key");
 fs.writeFileSync(path,privateKey.export({type:"pkcs8",format:"pem"}),{mode:0o600,flag:"wx",flush:true});return path;
});
let anchor=keys,history=[];
if(old){
 const prev=JSON.parse(fs.readFileSync(join(old,"config.json")));
 anchor=prev.anchor;history=prev.history;
 const signed=JSON.stringify({id:"roots",epoch:history.length+1,issued:Date.now(),keys});
 history.push({signed,signatures:[...prev.signers,...signers].map(p=>sign(null,Buffer.from(signed),fs.readFileSync(p)).toString("base64"))});
 if(JSON.stringify(chain(anchor,history))!==JSON.stringify(keys))throw Error("Invalid rotation");
}
put(dir,"anchor.json",anchor);
put(dir,"keys.json",keys);
put(dir,"config.json",{sequence:1,issued:Date.now(),notes:"Initial release",signers,history,anchor});
const access=randomBytes(32).toString("base64url");
put(dir,"access.json",{access,digest:createHash("sha256").update(access).digest("hex")});
console.log("Public fingerprint SHA256",createHash("sha256").update(JSON.stringify(anchor)).digest("hex"));
