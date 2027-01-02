import {it,expect,vi} from "vitest";
import {permission,localCount} from "./localCounts.js";
it("sends no cookie, nonce, full URL or consent claim in the isolated aggregate path",()=>{
 const post=vi.fn().mockResolvedValue({});
 vi.stubGlobal("fetch",post);
 try{
  localCount("home");expect(post).not.toHaveBeenCalled();
  permission(true,true);localCount("product","zoom","p");
  const [url,options]=post.mock.calls[0];
  expect(url).toBe("/api/local-count");
  expect(options.credentials).toBe("omit");
  expect(options.referrerPolicy).toBe("no-referrer");
  expect(JSON.parse(options.body)).toEqual({page:"product",kind:"zoom",product:"p",source:"internal"});
  vi.stubGlobal("navigator",{globalPrivacyControl:true});localCount("home");
  vi.stubGlobal("navigator",{doNotTrack:"1"});localCount("home");
  expect(post).toHaveBeenCalledTimes(1);
 }finally{permission(false);vi.unstubAllGlobals()}
});
