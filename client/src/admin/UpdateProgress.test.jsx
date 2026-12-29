import React from "react";
import {render,screen,cleanup} from "@testing-library/react";
import {it,expect,afterEach} from "vitest";
import UpdateProgress from "./UpdateProgress.jsx";
afterEach(cleanup);
it("only shows measured progress and verified backup",()=>{
 const {rerender}=render(<UpdateProgress item={{phase:"backup"}}/>);
 expect(screen.queryByText(/%|creato e verificato/)).toBeNull();
 rerender(<UpdateProgress item={{phase:"download",received:19,total:40,backupVerified:true}}/>);
 expect(screen.getByText(/47% · 19 \/ 40/)).toBeVisible();
 expect(screen.getByText(/creato e verificato/)).toBeVisible();
});
it("keeps disconnection separate from verified rollback",()=>{
 const {rerender}=render(<UpdateProgress item={{phase:"queued"}} connection="Offline"/>);
 expect(screen.queryByText(/Ripristino verificato/)).toBeNull();
 rerender(<UpdateProgress item={{phase:"rollback",active:2,sequence:3}}/>);
 expect(screen.getByText(/Ripristino verificato.*v2/)).toBeVisible();
});
