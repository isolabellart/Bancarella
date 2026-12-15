import React from "react";
import Valuation from "./Valuation.jsx";
import ShippingValuation from "./ShippingValuation.jsx";
import {Link} from "react-router-dom";
import {AdminI18nProvider,useAdminI18n} from "./i18n.jsx";
function Demo({shipping}){
  const {t,choose}=useAdminI18n();
  const [theme,setTheme]=React.useState("dark");
  return <div className="admin-shell" data-admin-theme={theme}>
    <main style={{maxWidth:1120,margin:"0 auto",padding:"clamp(16px,4vw,36px)"}}>
      <div className="vp"><div className="vp-panel">
        <b>{t("Demo pubblica · dati sintetici","Public demo · synthetic data")}</b>
        <p>{t("Simulazione locale nel browser. Nessun accesso al negozio reale. Le modifiche si azzerano ricaricando la pagina.","Browser-only simulation. No live shop access. Changes reset on reload.")}</p>
        <div className="vp-actions"><button type="button" onClick={()=>choose("it")}>IT</button><button type="button" onClick={()=>choose("en")}>EN</button><button type="button" onClick={()=>setTheme(v=>v==="dark"?"light":"dark")}>{t("Cambia tema","Switch theme")}</button></div>
      </div></div>
      <div className="vp vp-actions"><Link to="/">{t("Torna al negozio demo","Return to demo shop")}</Link><Link to={shipping?"/valuation-demo":"/shipping-demo"}>{shipping?t("Valutazione e prezzi","Valuation & pricing"):t("Tariffe di spedizione","Shipping rates")}</Link></div>
      {shipping?<ShippingValuation/>:<Valuation/>}
    </main>
  </div>
}
export default function ValuationDemo({shipping=false}){return <AdminI18nProvider><Demo shipping={shipping}/></AdminI18nProvider>}
