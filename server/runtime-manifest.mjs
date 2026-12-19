// Prepare a detached signing payload. Signing material is never read here.
import {inventory} from "./runtime-release.js";
import {edition} from "./edition.js";
import {realpathSync} from "node:fs";
const [dir,n,notes]=process.argv.slice(2);
const sequence=Number(n),issued=Date.now();
if(!notes||notes.length>2048||!Number.isSafeInteger(sequence)||sequence<=0)throw Error("Expected staged directory, sequence and changelog");
process.stdout.write(JSON.stringify({
  id:"runtime",edition,api:1,schema:1,migration:"none",format:1,sequence,issued,
  expires:issued+7*86400000,notes,channel:"stable",arch:process.arch,os:process.platform,
  node:process.versions.node.split('.')[0],digest:inventory(realpathSync(dir))
}));
