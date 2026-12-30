import React from "react";
import {Link,useLocation} from "react-router-dom";
export default function DemoBar(){
 const admin=useLocation().pathname.startsWith("/admin");
 const read=()=>localStorage.getItem(admin?"bc-admin-lang":"ls-storefront-language")||localStorage.getItem("ls-storefront-language")||"en";
 const [lang,set]=React.useState(read);
 React.useEffect(()=>{
  const update=()=>set(read());update();
  window.addEventListener("demo-lang",update);
  return ()=>window.removeEventListener("demo-lang",update);
 },[admin]);
 function reset(){
  sessionStorage.removeItem("bc-demo-v1");sessionStorage.removeItem("bc-demo-cart");
  for(const k of ["cart_v1","bc-hide-release-offer","bc-static-final-prep","bc-admin-theme","ls-storefront-theme","bc-admin-lang","ls-storefront-language"])localStorage.removeItem(k);
  history.replaceState(null,"",location.pathname);location.reload();
 }
 if(window.parent!==window)return null;
 const it=lang==="it";
 return <div className="bancarella-storefront" data-theme="dark">
   <div className="bc-order-demo">
    <strong>{it?"Demo · Dati simulati":"Demo · Simulated data"}</strong>
    <div className="bc-order-demo-controls">
     <Link className="filter" to={admin?"/":"/admin/dashboard"}>{admin?(it?"Negozio":"Store"):"Admin"}</Link>
     <button className="filter" onClick={reset}>{it?"Ripristina demo":"Reset demo"}</button>
    </div>
   </div>
 </div>
}
