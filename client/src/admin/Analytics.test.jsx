import React from "react";
import {render,screen,fireEvent} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import Analytics from "./Analytics.jsx";
const api=vi.hoisted(()=>({get:vi.fn(),post:vi.fn()}));
vi.mock("../services/api.js",()=>({default:api}));
it("renders populated analytics, retention durations and translated product statuses",async()=>{
 api.get.mockImplementation(path=>Promise.resolve({data:path==="/admin/analytics"?{
  policy:{enabled:false,days:90},products:[{id:"sample",title:"Demo",views:2,zoom:1,additions:0,artworkStatus:"for_sale"}],
  days:[{label:"2026-12-19",n:2}],pages:[{label:"catalog",n:2}],sources:[],devices:[],demo:true,excluded:true
 }:{available:false}}));
 render(<Analytics/>);
 expect(await screen.findByRole("heading",{name:"Statistiche"})).toBeInTheDocument();
 expect(Array.from(screen.getByLabelText("Conservazione in giorni").options).map(o=>o.textContent)).toEqual(["30","90","365","730"]);
 expect(screen.getByText("Visualizzazioni · 2")).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Stato"),{target:{value:"sold"}});
 expect(screen.queryByText(/Demo ·/)).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Stato"),{target:{value:"for_sale"}});
 expect(screen.getByText(/Demo ·/)).toBeInTheDocument();
});
