// Keep the original Admin, storefront, labels and CSS. Adapt only the offline actions.
// Refuse to build if the pinned source no longer contains an expected control.
import assert from "node:assert/strict";
export function adapt(code,id){
 function edit(start,end,replacement){
  const a=code.indexOf(start),b=end?code.indexOf(end,a+start.length):a+start.length;
  assert(a>=0&&b>a,id+" "+start);
  code=code.slice(0,a)+replacement+code.slice(b);
 }
 if(id.endsWith("/src/store/cart.jsx")){
  edit("const [items, setItems] = useState([]);",null,`const [items,setItems]=useState(()=>{
    try{return inFrame?[]:JSON.parse(sessionStorage.getItem("bc-demo-cart")||"[]")}catch{return []}
  });
  React.useEffect(()=>{if(!inFrame)try{sessionStorage.setItem("bc-demo-cart",JSON.stringify(items))}catch{}},[items]);`);
  return code;
 }
 if(id.endsWith("/src/pages/Checkout.jsx")){
  edit("setPreviewReceipt({ total, method: paymentMethod });",null,`try {
      const {data}=await api.post("/demo/order",{total,method:paymentMethod,items:items.map(({product,qty})=>({productId:product.id,qty}))});
      setPreviewReceipt({total,method:paymentMethod,orderId:data.id});
    } catch {alert(tx("Review your demo cart and stock.","Controlla il carrello e le disponibilità della demo."));return}`);
  edit("No money transferred. No order created.",null,"Simulated order in Admin. No money transferred.");
  edit("Nessun trasferimento di denaro. Nessun ordine creato.",null,"Ordine simulato in Admin. Nessun trasferimento di denaro.");
  return code;
 }
 if(id.endsWith("/src/pages/Paid.jsx")){
  edit("...DEMO_ORDER,",null,'...DEMO_ORDER,...(await api.get("/demo/order/"+hash)).data,');
  return code;
 }
 if(id.endsWith("/src/admin/Valuation.jsx")){
  edit('<fieldset disabled={busy}>',null,'<p>{t("Demo · Quotazioni esterne disattivate. Modifica i prezzi in sats dal catalogo.","Demo · External rates disabled. Edit prices in sats in the catalogue.")}</p><fieldset disabled>');
  return code;
 }
 if(id.endsWith("/src/admin/Settings.jsx")){
  edit('value={s.lightningAddress || ""}',null,'disabled value={s.lightningAddress || ""}');
  return code;
 }
 if(id.endsWith("/src/admin/Dashboard.jsx")){
  edit('target="_blank" rel="noopener" className="visit"',null,'className="visit"');
  return code;
 }
 if(id.endsWith("/src/admin/Orders.jsx")){
  edit("const studio =", ";","const studio = false");
  edit('import.meta.env.VITE_LOCAL_STUDIO==="true"',null,"true");
  return code.replace("Studio · ","Demo · ").replace("Studio · ","Demo · ");
 }
 if(id.endsWith("/src/admin/Updates.jsx")){
  edit("const ready =","return (\n    <section", "const ready=true;\n  ");
  edit("Creare un backup cifrato e procedere?",null,"Simulare l’operazione nella demo?");
  edit("Create an encrypted backup and proceed?",null,"Simulate this operation in the demo?");
  edit("{ operation, access:","{ headers: headers() },\n      );",'{operation,slot:extensions?"packing-list":"web"},\n        ');
  edit("Operazione riuscita. Ricarica la pagina per usare la versione attiva.",null,"Simulazione completata. Nessun software modificato.");
  edit("Done. Reload to use the active version.",null,"Simulation complete. No software changed.");
  edit("{!extensions && info.runtime && <section>",'<div className="bc-actions">',`<p>{t("Simulazione nel browser. Nessun pacchetto verrà scaricato o installato.","Browser simulation. No packages will be downloaded or installed.")}</p>
      {!extensions && <button type="button" onClick={()=>show([1])}>{t("Cerca aggiornamenti","Check for updates")}</button>}
      {(extensions||choices)&&<p>{extensions?"Packing list":"Web"} · v{installed+1}</p>}
      `);
  edit("disabled={!candidate || !ready}",null,'disabled={extensions?!!installed:!choices}');
  edit('onClick={() => apply("install")}',null,'onClick={() => {show(null);apply("install")}}');
  return code;
 }
 if(id.endsWith("/src/admin/UpdateProgress.jsx")){
  return code.replace("Update verified.","Simulated update.").replace("Aggiornamento verificato.","Aggiornamento simulato.").replace("Recovery verified","Simulated recovery").replace("Ripristino verificato","Ripristino simulato");
 }
 if(id.endsWith("/src/admin/Security.jsx")){
  edit("let body =","const { data } = await api.post", "const body=extra;\n      ");
  edit('download(\n          data,','if (["verify", "stage"].includes(action))',`message=t("Copia di prova creata nella scheda.","Test copy created in this tab.");}
      `);
  edit('t("Archivio verificato", "Verified backup")',null,'t("Copia demo verificata","Demo copy verified")');
  edit("Copia isolata, bloccata per riconciliazione",null,"Copia isolata di prova · prodotti e ordini");
  edit("Isolated copy, locked for reconciliation",null,"Isolated test copy · products and orders");
  edit("Ultimo archivio generato sul server",null,"Ultima copia in memoria");
  edit("Last archive generated on server",null,"Last in-memory copy");
  edit("last.edition,",'].join(" · ")','"Demo"');
  edit("Il backup include credenziali",'<h2>{t("Verifica o recupera"',`La simulazione conserva una copia nella memoria della scheda fino al prossimo ricaricamento. Nessun file cifrato viene generato.",
              "The simulation keeps a copy in this tab until reload. No encrypted file is created."
            )}
          </p>
          <button disabled={busy} onClick={()=>run("backup")}>{t("Simula backup","Simulate backup")}</button>
          `);
  edit('<label>\n            {t("Archivio cifrato"', '<div className="bc-actions">', '');
  edit("busy || !ready || password.length < 16 || !file",null,"busy || !last");
  edit("{backup ? (",null,`{!backup&&<p>{t("Sicurezza in sola lettura. Non inserire credenziali.","Read-only security preview. Do not enter credentials.")}</p>}
      {backup ? (`);
  edit(') : (\n        <>\n          <p>',null,') : (\n        <fieldset disabled>\n          <p>');
  edit('</>\n      )}\n    </section>',null,'</fieldset>\n      )}\n    </section>');
  return code;
 }
}
