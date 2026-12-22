# Nostr Shop Discovery

## Roadmap condivisa · proposta sperimentale
Obiettivo: rendere riconoscibili le vetrine dei venditori su qualsiasi client, indipendentemente da piattaforma e dominio, **solo per negozi che offrono accesso Nostr**. Anche un sito con altri metodi di accesso può partecipare se offre davvero quello Nostr. Nessun registro centrale.

### Bozza da discutere
Manifesto HTTPS proposto in `/.well-known/nostr-shop.json` (percorso e versione provvisori).

```json
{
  "platform": "example-shop",
  "version": "1.0",
  "name": "Example Shop",
  "icon": "https://shop.example/icon.png",
  "nostr_login": true,
  "auth": "nip07",
  "checkout": true
}
```

- Nome visualizzato e identificatore distinti, icona facoltativa. Checkout dichiarato separatamente, mai implicito. NIP-07 è un esempio di interfaccia signer. Definire come negoziare i metodi e verificare una sessione senza imporre gli endpoint di Bancarella.
- Separare piattaforma, URL della singola vetrina e identità del venditore. Supportare più venditori sullo stesso dominio. Definire come il profilo Nostr firmato pubblica il link, preservando website e altri metadati.
- Un manifesto è una dichiarazione non attendibile. Non prova identità, marchio o login funzionante. Senza login Nostr, con metodo incompatibile o manifesto assente/non valido, niente personalizzazione automatica né firma. Preservare sito generico e NIP-99.
- Consenso per account e origine, revoca, isolamento sessioni, nessuna autorizzazione implicita a firme, DM o pagamenti. Evitare tracciamento, richieste automatiche ai siti visitando profili e accesso a indirizzi locali.
- [ ] Confrontare NIP-01/07/24/46/55/98/99, proposte aperte e convenzioni well-known. Definire schema, compatibilità, errori, esempi positivi e negativi.
- [ ] Collaudare con implementazioni indipendenti. Preparare una bozza NIP in inglese su ciò che serve a Nostr e proporla alla comunità previa revisione. Nessun numero assegnato o adozione presunta.

### Bancarella · negozio di riferimento
Controparte client: [Postilla #79](https://github.com/isolabellart/Postilla/issues/79)
- [ ] Esporre il manifesto sul dominio di ogni installazione con login Nostr attivo. Se disattivato, ritirare la dichiarazione e gestire la scadenza della cache.
- [ ] Documentare la verifica della sessione con un esempio indipendente da Postilla. Verificare challenge monouso, dominio, scadenza, logout e compatibilità con il login attuale.
- [ ] Fornire esempi e test riutilizzabili da altri sviluppatori.
