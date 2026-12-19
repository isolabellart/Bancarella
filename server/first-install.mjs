// One-time trusted bootstrap from a source distribution. Updates thereafter run in Admin.
import fs from "node:fs";
import {join,resolve} from "node:path";
import {createHash} from "node:crypto";
import {feed,put} from "./release-feed.js";
import {edition} from "./edition.js";
const [dest,origin,pub,fingerprint,credential]=process.argv.slice(2);
const root=resolve(dest),anchor=JSON.parse(fs.readFileSync(pub));
if(!process.getuid()||!Array.isArray(anchor)||anchor.length<2||createHash("sha256").update(JSON.stringify(anchor)).digest("hex")!==fingerprint)throw Error("Verify trust anchor independently");
let access="";
if(credential){
 const s=fs.lstatSync(credential);
 if(!s.isFile()||s.uid!==process.getuid()||(s.mode&63)||s.size>128)throw Error("Private access file required");
 access=fs.readFileSync(credential,"utf8").trim();
 if(!access)throw Error("Missing credential");
}
process.env.BC_RELEASE_ORIGIN=origin;
const channel=feed(root,anchor,edition);
fs.mkdirSync(root,{mode:0o700});
if(fs.realpathSync(root)!==root)throw Error("Choose an absolute physical path");
put(root,"anchor.json",anchor);
put(root,"state.json",{active:0,highest:0});
const candidate=(await channel.list(access)).items.find(x=>x.edition===edition);
if(!candidate)throw Error("No eligible signed build for this platform");
await channel.stage({...candidate,access});
const n=candidate.sequence;
if(access)put(root,"access.json",{origin,token:access});
fs.symlinkSync("v"+n,join(root,"current"));
put(root,"state.json",{active:n,highest:n});
console.log(join(root,"v"+n,"server/runtime-supervisor.mjs"));
