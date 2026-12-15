import React from "react";
import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import ShippingValuation from "./ShippingValuation.jsx";
const api=vi.hoisted(()=>({get:vi.fn(),put:vi.fn(),post:vi.fn()}));
vi.mock("../services/api.js",()=>({default:api}));
it("shows fiat costs and a sats preview, including free shipping, before explicit confirmation",async()=>{
  const state={enabled:true,active:0,currency:"EUR",step:1000,revision:"r",latest:{rate:"78000",time:Date.now()},stale:false,backups:[],
    rows:[{key:"one",name:"Italy",countries:["IT"],mode:"fixed",priceSats:20000,current:"15.60",token:"t1"},{key:"two",name:"World",countries:["ALL"],mode:"fixed",priceSats:0,current:"0",token:"t2"}]};
  api.get.mockResolvedValue({data:state});
  api.post.mockResolvedValue({data:state});
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
  try{
    render(<ShippingValuation/>);
    await screen.findByText("Converti tutte le tariffe (max 500)");
    fireEvent.click(screen.getByText("Converti tutte le tariffe (max 500)"));
    const inputs=screen.getAllByLabelText("Costo · EUR");
    fireEvent.change(inputs[0],{target:{value:"20"}});
    expect(screen.getByText("26.000 sats")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Conferma tariffe · 2"));
    await waitFor(()=>expect(api.post).toHaveBeenCalledWith("/admin/valuation/shipping/convert",expect.objectContaining({rows:[
      {key:"one",token:"t1",mode:"dynamic",amount:"20",priceSats:26000},
      {key:"two",token:"t2",mode:"dynamic",amount:"0",priceSats:0}]})));
  }finally{confirm.mockRestore();}
});
