// Run once from the trusted first checkout. Existing installations are never overwritten.
import fs from "node:fs";
import {join,resolve} from "node:path";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {extract,put,validate} from "./release-feed.js";
import {edition} from "./edition.js";
export async function bootstrap(root,folder,anchor,envelope,expected=edition){
 fs.mkdirSync(root,{mode:0o700});
 const m=validate(root,anchor,envelope);
 if(!m.archive||m.edition!==expected||fs.realpathSync(root)!==root)throw Error("Unexpected edition or path");
 await extract(fs.createReadStream(join(folder,m.archive+".bcr")),m,root);
 put(root,"anchor.json",anchor);
 put(root,"roots.json",envelope.history||[]);
 put(root,"v"+m.sequence+".json",envelope);
 put(root,"state.json",{active:m.sequence,highest:m.sequence});
 fs.symlinkSync("v"+m.sequence,join(root,"current"));
 return join(root,"v"+m.sequence,"server","runtime-supervisor.mjs");
}
if(pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [dest,folder,trust,fingerprint]=process.argv.slice(2);
 const anchor=JSON.parse(fs.readFileSync(trust));
 if(createHash("sha256").update(JSON.stringify(anchor)).digest("hex")!==fingerprint)throw Error("Untrusted anchor");
 const catalog=JSON.parse(fs.readFileSync(join(folder,"catalog.json")));
 if(catalog.length!==1)throw Error("Select one release");
 console.log(await bootstrap(resolve(dest),folder,anchor,catalog[0]));
}
