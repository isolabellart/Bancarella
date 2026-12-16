import { describe, expect, it } from "vitest";
import api, {absoluteApiUrl} from "./api.js";
describe("offline public Bancarella demo",()=>{
 it("contains six purchasable sample products and archive examples",async()=>{
  const {data}=await api.get("/products");
  expect(data.filter(p=>p.artworkStatus==="for_sale"&&p.available)).toHaveLength(6);
  expect(data.some(p=>p.artworkStatus==="sold")).toBe(true);
  expect(data.filter(p=>p.artworkStatus!=="for_sale").every(p=>p.priceSats===undefined)).toBe(true);
  expect(new Set(data.map(p=>p.id)).size).toBe(data.length);
  for(const p of data){expect(p.titleIt).toBeTruthy();expect(absoluteApiUrl(p.mainImage)).toMatch(/^data:image\//);expect((await api.get("/products/"+p.id)).data.id).toBe(p.id);}
 });
 it("has Bancarella branding and no live payment configuration",async()=>{
  const {data}=await api.get("/public-settings");
  expect(data.storeName).toContain("Bancarella");
  expect(data.logoDark).toMatch(/^data:image\//);
  expect(data.lightningAddress).toBe("");
  expect(data.nostrNpub).toBe("");
  expect(data.nostrRelays).toEqual([]);
 });
 it("rejects external image URLs and writes",async()=>{
  expect(absoluteApiUrl("https://example.com/x")).toBe("");
  expect(absoluteApiUrl("/api/hello")).toBe("");
  for(const method of ["post","put","patch","delete"]) await expect(api[method]("/orders",{})).rejects.toThrow("Offline preview");
 });
});
