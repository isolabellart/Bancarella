import fs from "fs";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nip19,generateSecretKey,finalizeEvent } from "nostr-tools";
import { DB_PATH } from "./helpers.js";

vi.mock("../nostr.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    fetchNostrEventByNevent: vi.fn(),
    fetchProfile: vi.fn(async () => ({ name: "Test author" })),
    relaysFrom: vi.fn(() => [])
  };
});

async function loadApp() {
  if (fs.existsSync(DB_PATH)) fs.rmSync(DB_PATH);
  vi.resetModules();
  const mod = await import("../index.js");
  return mod.app;
}

describe("public Nostr testimonials", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("returns more than 12 configured testimonials", async () => {
    const app = await loadApp();
    const { Settings } = await import("../db.js");
    const nostr = await import("../nostr.js");

    const key=generateSecretKey();
    const events=Array.from({length:24},(_,i)=>finalizeEvent({kind:i===22?4:1,content:"Test <script> "+i,created_at:1,tags:[]},key));
    const identifiers=events.map(({id,pubkey})=>nip19.neventEncode({id,author:pubkey,relays:[]}));
    events[23].content="changed";
    Settings.setAll({nostrTestimonials:identifiers.join("\n")});
    nostr.fetchNostrEventByNevent.mockImplementation(async id=>events[identifiers.indexOf(id)]);
    const res = await request(app).get("/api/public/nostr-testimonials");

    expect(res.status).toBe(200);
    expect(res.body.testimonials).toHaveLength(22);
    expect(nostr.fetchNostrEventByNevent).toHaveBeenCalledTimes(24);
    const {readablePage}=await import("../discovery.js");
    const page=readablePage('<head></head><body><div id="root"></div></body>',{path:"/",title:"Lab",testimonials:res.body.testimonials});
    expect(page).toContain('id="testimonials"');
    expect(page).toContain("Test &lt;script&gt; 0");
    expect(page).toContain(identifiers[0]);
    expect(page).not.toContain(identifiers[22]);
    expect(page).not.toContain("changed");
  });
});
