import React from "react";
import {render,screen,fireEvent,cleanup,waitFor} from "@testing-library/react";
import {it,expect,vi} from "vitest";
import {MemoryRouter,Routes,Route} from "react-router-dom";
import Dashboard from "./Dashboard.jsx";
vi.mock("../store/settings.jsx",()=>({useSettings:()=>({settings:{}})}));
function mount(){
 return render(<MemoryRouter initialEntries={["/admin/dashboard/updates"]}>
   <Routes><Route path="/admin/dashboard" element={<Dashboard/>}>
    <Route path="updates" element={<Updates/>}/><Route path="products" element={<p>List</p>}/>
   </Route></Routes>
 </MemoryRouter>);
}
import Updates from "./Updates.jsx";
const api=vi.hoisted(()=>({get:vi.fn(),post:vi.fn()}));
vi.mock("../services/api.js",()=>({default:api}));
it("shows no promotion by default; only exposes a fresh offer after check, hides and restores it locally",async()=>{
 localStorage.clear();
 api.get.mockImplementation(path=>Promise.resolve({data:path==="/admin/updates"?{edition:"Bancarella",available:true,runtime:{online:true,active:1}}:path==="/admin/overview"?{edition:"Bancarella"}:{csrf:"fixture"}}));
 const offer={url:"https://updates.example.invalid/bancarella-plus",expires:Date.now()+60000};
 api.post.mockResolvedValueOnce({data:{items:[]}}).mockResolvedValueOnce({data:{items:[],offer}}).mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({data:{items:[],offer}});
 mount();
 const check=await screen.findByRole("button",{name:"Cerca aggiornamenti"});
 expect(screen.queryByRole("link",{name:"Scopri Bancarella Plus"})).toBeNull();
 fireEvent.click(check);await waitFor(()=>expect(check).not.toBeDisabled());
 expect(screen.queryByRole("link",{name:"Scopri Bancarella Plus"})).toBeNull();
 fireEvent.click(check);
 const link=await screen.findByRole("link",{name:"Scopri Bancarella Plus"});
 expect(link).toBe(screen.getByRole("navigation").lastElementChild);
 expect(link.querySelector("path").getAttribute("d")).toBe(screen.getByRole("link",{name:"Estensioni"}).querySelector("path").getAttribute("d"));
 expect(link).toHaveAttribute("href",offer.url);expect(link).toHaveAttribute("referrerpolicy","no-referrer");
 fireEvent.click(screen.getByRole("button",{name:"Nascondi"}));expect(screen.queryByRole("link",{name:"Scopri Bancarella Plus"})).toBeNull();
 expect(localStorage.getItem("bc-hide-release-offer")).toBe("1");
 fireEvent.click(screen.getByRole("button",{name:"Mostra collegamento nascosto"}));
 expect(screen.getByRole("link",{name:"Scopri Bancarella Plus"})).toBeVisible();
 fireEvent.click(check);await waitFor(()=>expect(check).not.toBeDisabled());expect(screen.queryByRole("link",{name:"Scopri Bancarella Plus"})).toBeNull();
 fireEvent.click(check);await screen.findByRole("link",{name:"Scopri Bancarella Plus"});
 fireEvent(window,new Event("offline"));expect(screen.queryByRole("link",{name:"Scopri Bancarella Plus"})).toBeNull();
 cleanup();localStorage.clear();
});

it("keeps a verified notice across navigation but discards late replies after going offline",async()=>{
 api.get.mockImplementation(path=>Promise.resolve({data:path==="/admin/updates"?{edition:"Bancarella",available:true,runtime:{online:true,active:1}}:{csrf:"fixture",edition:"Bancarella"}}));
 const data={items:[],offer:{url:"https://updates.example.invalid/bancarella-plus",expires:Date.now()+60000}};
 let finish;
 api.post.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValueOnce({data});
 mount();
 const check=await screen.findByRole("button",{name:"Cerca aggiornamenti"});
 fireEvent.click(check);fireEvent(window,new Event("offline"));finish({data});
 await waitFor(()=>expect(check).not.toBeDisabled());
 expect(screen.queryByText("Scopri Bancarella Plus")).toBeNull();
 fireEvent.click(check);await screen.findByText("Scopri Bancarella Plus");
 fireEvent.click(screen.getByRole("link",{name:"Catalogo"}));
 await screen.findByText("List");
 expect(screen.getByText("Scopri Bancarella Plus")).toBeVisible();
 cleanup();
});

it.each([
 ["Bancarella Plus","https://updates.example.invalid/bancarella-plus",60000],
 ["Bancarella Plus Master","https://updates.example.invalid/bancarella-plus",60000],
 ["Bancarella","http://updates.example.invalid/bancarella-plus",60000],
 ["Bancarella","https://updates.example.invalid/other",60000],
 ["Bancarella","https://updates.example.invalid/bancarella-plus",-1]
])("ignores an ineligible offer for %s (%s, %s)",async(edition,url,ttl)=>{
 api.get.mockImplementation(path=>Promise.resolve({data:path==="/admin/updates"?{edition,available:true,runtime:{online:true,active:1}}:{csrf:"fixture",edition}}));
 api.post.mockResolvedValueOnce({data:{items:[],offer:{url,expires:Date.now()+ttl}}});
 mount();
 const check=await screen.findByRole("button",{name:"Cerca aggiornamenti"});
 fireEvent.click(check);
 await waitFor(()=>expect(check).not.toBeDisabled());
 expect(screen.queryByText("Scopri Bancarella Plus")).toBeNull();
 cleanup();
});
