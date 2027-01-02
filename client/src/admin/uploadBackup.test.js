import {it,expect,vi} from "vitest";
import {uploadBackup} from "./uploadBackup.js";
it("retries only the lost part, preserves offsets and sends credentials once",async()=>{
  const sent=[];
  const file=new Blob(["abcdef"]);
  let fail=true;
  const api={post:async (path,body,{headers})=>{
    sent.push([path.split("/").pop(),headers["X-BC-Offset"],body.pin]);
    if(path.endsWith("verify"))return {data:{id:"synthetic",part:3}};
    if(path.endsWith("part")){
      if(fail){fail=false;throw Error("lost acknowledgement");}
      return {data:{offset:Number(headers["X-BC-Offset"])+body.size}};
    }
    return {data:{ok:true}};
  }};
  const progress=vi.fn();
  await uploadBackup(api,"verify",{pin:"test"},file,{},progress);
  expect(sent).toEqual([["verify",undefined,"test"],["part","0",undefined],["part","0",undefined],["part","3",undefined],["finish",undefined,undefined]]);
  expect(progress).toHaveBeenLastCalledWith(6,6,0);
});
it("never resubmits a restore if the result is uncertain",async()=>{
 const post=vi.fn().mockResolvedValueOnce({data:{id:"test",part:3}})
  .mockResolvedValueOnce({data:{offset:3}}).mockRejectedValueOnce(Error("offline"));
 await expect(uploadBackup({post},"stage",{},new Blob(["abc"]),{},()=>{})).rejects.toThrow("offline");
 expect(post).toHaveBeenCalledTimes(3);
});
