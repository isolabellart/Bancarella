# Prima del rilascio / Before release

Solo laboratorio. Nessun comando di produzione in questa guida. Lab only.

1. Per provare l’interfaccia, da una copia pulita e verificata del branch di integrazione con Node 24, eseguire i comandi sotto. Si installano dipendenze in quella copia e si crea un profilo sintetico locale. Aprire http://127.0.0.1:8080/admin con il PIN mostrato. Arrestare con Ctrl-C. Ripetere l’avvio per verificare la persistenza. In caso di problemi lasciare il profilo intatto e tornare alla copia precedente. Non copiare configurazioni o dati del negozio.
2. Provare Proton Authenticator su un profilo di test separato. Conservare i codici di riserva offline. Verificare che il PIN da solo non apra Admin, che un codice usato sia rifiutato e che il recupero funzioni. Non condividere QR, PIN o archivio.
3. Prima di ogni rilascio rivedere le prove di ripristino, riconciliazione, compatibilità provider e gestione chiavi. Tenere disabilitati i servizi non verificati. Non usare il ramo di prova su un negozio.

```sh
(cd server && npm ci --include=optional --ignore-scripts) &&
(cd client && npm ci --include=dev --include=optional --ignore-scripts) &&
node server/studio.mjs
```

Use a clean checkout and Node 24. This creates a separate synthetic Studio profile. Open the loopback Admin with the printed PIN and stop with Ctrl-C. Keep previous profiles intact. Test second-factor recovery separately. Never share credentials or backups. Release approval requires reconciliation, provider checks and signing review.

## Static storefront / Vetrina statica
Only in an isolated Free checkout with both sets of dependencies installed, a free port 8080 and a fresh private output directory, run `node client/static-preview.mjs /absolute/path/to/output`. Serve only its Bancarella subdirectory at /Bancarella/ after approval. Test hash navigation, theme, product, cart and checkout. No Admin or persistent order processing in the static site. Back up the previous static directory before any future publication. Never point the demo at a live API.
