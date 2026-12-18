import {it,expect,vi} from "vitest";
import {createHash} from "node:crypto";
let amount=100001;
vi.mock("light-bolt11-decoder",()=>({decode:()=>({sections:[{name:"payment_hash",value:"ab".repeat(32)},{name:"amount",value:amount}]})}));
it("checks exact millisats, proof, original invoice and an HTTPS verification endpoint",async()=>{
 vi.stubEnv("LNURL_PAY_URL","https://example.invalid/metadata");
 const {createInvoiceSats,invoiceStatus}=await import("../lnurl.js");
 const verifyUrl="https://example.invalid/check";
 let receipt;
 vi.stubGlobal("fetch",async url=>({ok:true,json:async()=>url.endsWith("metadata")?
   {tag:"payRequest",callback:"https://example.invalid/cb",maxSendable:999999}:url.includes("/cb")?{pr:"invoice",verify:verifyUrl}:receipt}));
 await expect(createInvoiceSats({amount:100})).rejects.toThrow("amount mismatch");
 amount=100000;
 expect((await createInvoiceSats({amount:100})).satoshis).toBe(100);
 const paymentHash=createHash("sha256").update(Buffer.alloc(32,17)).digest("hex");
 const status=()=>invoiceStatus({paymentHash,verifyUrl,paymentRequest:"invoice"});
 receipt={settled:true};expect(await status()).toBe("PENDING");
 receipt.preimage="22".repeat(32);expect(await status()).toBe("PENDING");
 receipt.preimage="11".repeat(32);receipt.pr="different";expect(await status()).toBe("PENDING");
 receipt.pr="invoice";expect(await status()).toBe("PAID");
 await expect(invoiceStatus({paymentHash,verifyUrl:"http://example.invalid"})).rejects.toThrow("Invalid LNURL endpoint");
});
