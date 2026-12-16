import React, {useState} from "react";
import {Link} from "react-router-dom";
import ProductCard from "./ProductCard.jsx";
export function DemoCatalog({products,language}) {
  const it=language==="it";
  const [category,setCategory]=useState("all");
  const [sort,setSort]=useState("default");
  const categories=[["all","All products","Tutti"],["home","Home & living","Casa"],["accessories","Accessories","Accessori"],["prints","Prints","Stampe"]];
  const visible=products.filter(p=>category==="all"||p.category===category);
  if(sort!=="default")visible.sort((a,b)=>sort==="asc"?a.priceSats-b.priceSats:b.priceSats-a.priceSats);
  return <section className="demo-catalog" aria-labelledby="demo-catalog-heading">
    <div className="demo-catalog-header"><div><span className="eyebrow">{it?"Prodotti e prezzi fittizi":"Fictional products and prices"}</span><h2 id="demo-catalog-heading">{it?"Catalogo demo":"Demo catalog"}</h2></div>
    <div className="demo-catalog-controls" role="group" aria-label={it?"Filtri catalogo":"Catalog filters"}>
      {categories.map(([id,en,italian])=><button type="button" key={id} className={category===id?"filter active":"filter"} aria-pressed={category===id} onClick={()=>setCategory(id)}>{it?italian:en}</button>)}
      <select aria-label={it?"Ordina per prezzo":"Sort by price"} value={sort} onChange={e=>setSort(e.target.value)}><option value="default">{it?"In evidenza":"Featured"}</option><option value="asc">{it?"Prezzo crescente":"Price: low to high"}</option><option value="desc">{it?"Prezzo decrescente":"Price: high to low"}</option></select>
    </div></div>
    <div className="demo-product-grid">{visible.map(p=><ProductCard p={p} key={p.id}/>)}</div>
    <Link className="text-action" to="/gallery">{it?"Apri il catalogo completo":"Browse the full catalog"} →</Link>
  </section>;
}
export function DemoFeatures({language}) {
  const it=language==="it";
  const features=[["₿","Bitcoin payments","Pagamenti Bitcoin","Bitcoin and Lightning in the real shop; disabled here.","Bitcoin e Lightning nel negozio reale; disattivati qui."],["▤","Self-hosted","Self-hosted","Run your own storefront.","Gestisci il negozio sul tuo server."],["⚙","Simple admin","Admin semplice","Try the pricing and shipping tools.","Prova gli strumenti prezzi e spedizioni."],["⊕","Image zoom","Zoom immagini","Explore product details.","Esplora i dettagli dei prodotti."],["A/文","Bilingual storefront","Negozio bilingue","Switch between English and Italian.","Passa dall’inglese all’italiano."],["⚡","Nostr-friendly","Compatibile con Nostr","Nostr integration in the real shop.","Integrazione Nostr nel negozio reale."]];
  return <section className="demo-features" aria-label={it?"Funzionalità Bancarella":"Bancarella features"}>{features.map(([icon,en,italian,desc,descIt])=><div key={en}><span aria-hidden="true" className="demo-feature-icon">{icon}</span><h3>{it?italian:en}</h3><p>{it?descIt:desc}</p></div>)}</section>;
}
