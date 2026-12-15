import React from "react";
import {render,fireEvent,screen,renderHook,act} from "@testing-library/react";
import {expect,it} from "vitest";
import {Simulator,useValuation} from "./Valuation.jsx";
import PriceNotice from "../components/PriceNotice.jsx";

it("keeps valuation out of ordinary editing and distinguishes new and existing works",()=>{
  const initial={priceSats:123456,valuation:{config:{enabled:true,mode:"dynamic",artist:true,coefficient:"6",currency:"EUR",step:1000},
    latest:{rate:"78000"}}};
  const {result,rerender}=renderHook(p=>useValuation(p,50,40,123456),{initialProps:initial});
  expect(result.current.price).toBe(693000);
  act(()=>result.current.change({amount:"585.00"}));
  expect(result.current.price).toBe(750000);
  act(()=>result.current.change({override:"7.5"}));
  expect(result.current.suggested).toBe("675.00");
  expect(result.current.price).toBe(750000);
  act(()=>result.current.change({mode:"hybrid",base:750001}));
  expect(result.current.price).toBe(750001);
  act(()=>result.current.change({mode:"fixed"}));
  expect(result.current.price).toBe(123456);
  rerender({id:"old",priceSats:123456});
  const old=renderHook(()=>useValuation({...initial,id:"old"},50,40,123456));
  expect(old.result.current.price).toBe(123456);
  const disabled=renderHook(()=>useValuation({id:"old"},50,40,123456));
  expect(disabled.result.current.payload).toBeUndefined();
});

it("shows the gallery minimum, flags impossible costs and requests explicit acceptance",()=>{
  let accepted=false;
  render(<><Simulator currency="EUR"/><PriceNotice changes={[{title:"Test",old:100,price:101}]}
    acceptPrices={()=>{accepted=true;}} tx={en=>en}/></>);
  expect(screen.getByText(/942,41 EUR/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Commissione %"),{target:{value:"90"}});
  expect(screen.getByText(/inferiore al 100/)).toBeInTheDocument();
  expect(accepted).toBe(false);
  fireEvent.click(screen.getByText("Accept new prices"));
  expect(accepted).toBe(true);
});
