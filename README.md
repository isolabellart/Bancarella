# 🖼️ bancarella.

**Your shop. Your Bitcoin. Your freedom.**

[English](#english) · [Italiano](#italiano)

---

## English

Bancarella is a self-hosted online shop for independent
creators, artists, artisans and small merchants.

A place to sell directly, receive Bitcoin and retain
control over your own store and data.

Developed by IsolabellArt from the foundations of
[MaviLabArt/BoltCanvas](https://github.com/MaviLabArt/BoltCanvas),
Bancarella follows its own development direction.

### The Dark Atelier

A distinctive storefront designed around simplicity,
warm tones, typography and generous space for products.

- Responsive desktop and mobile layouts.
- English and Italian storefront.
- Light and dark appearance.
- Featured products and searchable catalogue.
- Product galleries and image zoom.
- Shopping cart, checkout and order history.
- Configurable shipping and editorial content.
- Optimized image delivery.

Desktop and mobile screenshots will be added after
production deployment.

### Bitcoin payments

All prices are expressed in satoshis.

Lightning and on-chain providers are configured separately.

| Lightning provider | Configuration |
| --- | --- |
| LNURL (default) | lnurl |
| Blink | blink |
| LND | lnd |
| BTCPay Server | btcpay |
| Nostr Wallet Connect | nwc |

| On-chain provider | Configuration |
| --- | --- |
| XPUB (default) | xpub |
| BTCPay Server | btcpay |

LNURL requires a compatible LNURL-pay service supporting
payment verification (LNURL-verify / LUD-21).

XPUB payments go directly to addresses derived from
the merchant's Bitcoin wallet. Transactions are monitored
through an Esplora-compatible API.

A transaction in the mempool is not a confirmed payment.
By default, the full expected amount must be confirmed
before the order is marked as paid.

Boltz swap integration has been retired.
Historical order data is preserved.

### Nostr integration

Optional features include:

- Nostr authentication and order history.
- Configurable relays and shop identity.
- NIP-05 identity and additional aliases.
- Product comments and testimonials.
- Product teaser publishing.
- Order-status notifications via Nostr direct messages.

Publishing and notifications require the appropriate
configuration and authorization.

### Administration

[Valuation & Pricing](docs/artwork-pricing.md) is optional. Keep fixed sats, choose a private reference value or set a floor. Artists can use a coefficient and preview a batch before approval. Customers pay only in Bitcoin.

The administration area is available at /admin.

- Product and image management.
- Product availability and artwork status.
- Catalogue ordering and featured products.
- Store content and visual settings.
- Order management, courier and tracking information.
- Optional email and ntfy notifications.

#### Visual storefront editor

Sign in at `/admin` with your administrator PIN and open **Storefront**
(**La vetrina** in Italian). The workspace combines editing controls with
a live visual preview of the shop.

- Select a page or section, including the homepage, catalogue, About,
  Commissions, shipping and footer.
- Edit the shop identity, logos, typography, colours, navigation, editorial
  text and featured products. Manage the available storefront languages in
  Preferences and select the language to edit where applicable.
- Switch between desktop and mobile layouts, light and dark appearance,
  or expand the preview.
- Changes to supported visual fields appear in the preview before saving.
  Select **Save** to publish changes or **Cancel** to discard unsaved edits.

The editorial preview is part of the authenticated administration area,
including normal production builds. Do not enable the global demo flags
`VITE_PREVIEW_MODE` or `PREVIEW_MODE` on a live shop just to use this editor.
The embedded preview is intended for visual checks, not real checkout,
Lightning tips, Nostr login or sending commission requests. External
embeds and some Nostr content are intentionally limited.

Serve the admin and storefront on the same origin. If you add reverse-proxy
security headers, ensure they allow the authenticated same-origin editorial
iframe (`/?atelierPreview=1`); do not disable framing protections globally.
If the editor does not load, check the admin session, browser console and
proxy headers (in particular CSP and X-Frame-Options). Build the client
with `VITE_PREVIEW_MODE=false` for production.

### Technology

React, Vite, Tailwind CSS, Node.js, Express,
SQLite, nostr-tools, Sharp and Vitest.

### Server requirements and hosting

For a small shop, choose an always-on Linux server with persistent local storage.
Bancarella needs a running Node.js process to check payments. SQLite stores
orders and product images in `shop.db`. Keep consistent backups off the server.

| Suggested starting point | CPU | RAM | Persistent SSD |
| --- | ---: | ---: | ---: |
| Low traffic, frontend built elsewhere | 1 vCPU | 2 GB | 20 GB |
| Small production shop, local builds and image processing | 2 vCPUs | 4 GB | 40 GB |

These are estimates for the shop alone. Allow extra space for image growth,
backups and a rollback copy. Size any self-hosted Bitcoin or Lightning node separately.

<details>
<summary>What we measured on Debian 13</summary>

On 13 December 2026, we ran [`b69592e`](https://github.com/isolabellart/Bancarella/commit/b69592e062ff73db5f68285c9d8c7967b8e81cd9)
on Debian 13 x86-64 with Node.js 24.24.0 pinned to one logical CPU.
The synthetic catalogue contained 48 WebP images (1600 × 1200, 62.3 MiB database).
Across three starts, the Node process peaked at 379–396 MiB RSS while serving
pages, thumbnails and images with four concurrent requests. We did not set a RAM limit.
This reading excludes the OS, proxy, builds, uploads and real payment traffic.

</details>

#### Free and low-cost options

Monthly examples checked on 13 December 2026. Confirm regional availability,
renewal prices, taxes and the cost of a domain, backups and outbound traffic.

| Option | Monthly cost | Best fit |
| --- | --- | --- |
| [Oracle Cloud Always Free A1](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | €0 within the free quota | Trials. ARM64 availability varies, and Oracle can reclaim idle instances. Test native dependencies on ARM64 first. |
| [OVHcloud VPS-1, Italy](https://www.ovhcloud.com/it/vps/) | From €3.81 + VAT (€4.65 incl. Italian VAT) | 2 vCores, 4 GB RAM and 40 GB NVMe. A good starting point for a small shop. |
| [Hetzner Cloud CX23](https://www.hetzner.com/cloud/) | [€5.49](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/) + [€0.50 for primary IPv4](https://docs.hetzner.com/cloud/servers/primary-ips/overview/), excl. VAT | 2 vCPUs, 4 GB RAM and 40 GB storage. Prices for Germany and Finland. |

Avoid static-only hosting and services with temporary disks. For example,
[Render Free](https://render.com/docs/free) sleeps after inactivity and loses
local SQLite changes on restart or redeploy.

### Installation

Supported Node.js versions for the complete application:

- Node.js 22.22.2 or later in the 22.x series.
- Node.js 24.15.0 or later in the 24.x series.
- Node.js 26 or later.

For a new installation, from the repository root:

    (cd server && npm ci)
    (cd client && npm ci && npm run build)

Create the server configuration without overwriting
an existing configuration:

    cd server
    umask 077
    test -e .env || cp .env.example .env

Edit server/.env before starting the application.

Configure strong, unique values for ADMIN_PIN and
SESSION_SECRET, together with the database location
and the selected payment providers.

### Payment configuration

A typical LNURL and XPUB configuration uses:

    LIGHTNING_PAYMENT_PROVIDER=lnurl
    LNURL_LIGHTNING_ADDRESS=
    ONCHAIN_PROVIDER=xpub
    ONCHAIN_ENABLED=true
    ONCHAIN_XPUB=
    ONCHAIN_AMOUNT_TOLERANCE_PCT=0

Supply your own Lightning address and wallet XPUB.

Use a dedicated wallet account with a fresh derivation
space to avoid address reuse. Verify the address type,
network and derived addresses against your wallet.

Never provide a wallet seed or private spending key.

Other provider settings are documented in the code
and server/.env.example.

BTCPay Server requires its URL, API key and store ID.
Configure the required API permissions and webhook
authentication before accepting payments.

### Running the shop

From server/:

    npm start

The server serves client/dist and exposes the API
on the configured port, normally 8080.

For production, use HTTPS through a reverse proxy
such as Caddy and a process manager such as PM2
or systemd.

Open /admin and complete the store configuration
before accepting orders.

### Commission and contact email (SMTP)

The public Commissions page includes a form that sends requests to a
merchant-controlled mailbox. Configure SMTP in the server's private
`.env` file (see [server/.env.example](server/.env.example)).
For example, with a provider using authenticated SMTP submission and STARTTLS:

```dotenv
SMTP_ENABLED=true
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=shop@example.com
SMTP_PASS=
SMTP_FROM_NAME=My Shop
SMTP_FROM_ADDRESS=shop@example.com
SMTP_ENVELOPE_FROM=shop@example.com
SMTP_COMMISSIONS_TO=commissions@example.com
```

Replace all example values with your provider's settings and supply your
SMTP password or app-specific password privately. For implicit TLS
(commonly port 465), use the provider's required port and
`SMTP_SECURE=true`. Keep TLS certificate verification enabled.

**`SMTP_COMMISSIONS_TO` is required for commission delivery.** It is a
single destination address, separate from the sender and order-status
email configuration. Leaving it empty disables delivery, even when SMTP
is otherwise enabled. The contact form may still be visible.

Bancarella uses the configured shop sender and recipient; the visitor's
email is used as Reply-To. The message includes the visitor's name,
email address and message on separate lines. Press Reply in your email
client to respond directly to the visitor.

After editing `.env`, restart only the shop process to load the new
configuration. Send one test request from the public Commissions page
using your own test details and verify delivery and Reply-To. The editorial
preview and global demo do not send real requests. SMTP acceptance alone
does not guarantee inbox delivery.

If the form reports "Unable to send your message. Please try again later",
check that SMTP is enabled and the host, TLS mode, credentials,
sender, envelope sender and commission recipient are correct. Check your
provider's logs and spam folder without exposing credentials or customer
messages. The form also validates required fields and limits attempts to
three per IP and thirty globally per 15-minute window per server process.
Avoid repeated test submissions. Keep `.env` private and never commit it.

### Security and backups

- Never commit .env files, credentials or private keys.
- Protect administrative access and session secrets.
- Back up SQLite using a consistent database snapshot.
- Preserve artwork images and persistent store data.
- Verify backup restoration procedures.
- Build updates outside the live application directory.
- Test payments before accepting real customer orders.

### Development status

Bancarella is under active development.

Features must be validated on the relevant branch
before being considered ready for production.

At `b69592e`, 242 automated tests passed and the production
frontend built successfully in an isolated environment. Real payment and deployment validation
remain separate steps.

### Origins and license

Bancarella is an independently developed derivative of
[MaviLabArt/BoltCanvas](https://github.com/MaviLabArt/BoltCanvas).
Credit and existing copyright notices belong to the original authors,
IsolabellArt and all respective contributors; Git history records their changes.

Bancarella adopts the **GNU General Public License, version 3 (GPL-3.0)** for
its own software contributions and the combined covered software, subject
to the rights of the respective copyright holders. See [LICENSE](LICENSE).
BoltCanvas published the same license in
[commit c06ae2d](https://github.com/MaviLabArt/BoltCanvas/commit/c06ae2d22283c181c14f6d1550ac557f235c40d8).
Independent development does not imply a change of ownership of inherited code.

Bancarella has been modified from BoltCanvas; the dated Git history identifies
the changes. Third-party components retain their applicable licenses and notices.
Redistribution of covered binaries must comply with the GPL, including access
to the corresponding source. Store content uploaded by merchants (including
artwork, photographs and customer data) is not licensed by this software license;
no separate trademark or artwork rights are granted. Rights to existing
repository assets must be assessed individually.

The upstream license was verified on December 14, 2026. Coverage of inherited
revisions and third-party contributions must be confirmed before independent
release. See [licensing review](docs/licensing-review.md).

---

## Italiano

Bancarella è un negozio online auto-ospitato pensato
per creatori indipendenti, artisti, artigiani e piccoli
commercianti.

Un luogo dove vendere direttamente, ricevere Bitcoin
e mantenere il controllo del proprio negozio e dei dati.

Sviluppato da IsolabellArt a partire dalle fondamenta di
[MaviLabArt/BoltCanvas](https://github.com/MaviLabArt/BoltCanvas),
Bancarella segue una propria direzione di sviluppo.

### The Dark Atelier

Un'identità grafica costruita attorno alla semplicità,
ai toni caldi, alla tipografia e allo spazio dedicato
ai prodotti.

- Interfaccia responsive per computer e smartphone.
- Negozio in inglese e italiano.
- Aspetto chiaro e scuro.
- Prodotti selezionati e catalogo ricercabile.
- Gallerie fotografiche e ingrandimento delle immagini.
- Carrello, checkout e storico degli ordini.
- Spedizioni e contenuti editoriali configurabili.
- Distribuzione ottimizzata delle immagini.

Le schermate desktop e smartphone saranno aggiunte
dopo la messa in produzione.

### Pagamenti Bitcoin

Tutti i prezzi sono espressi in satoshi.

I provider Lightning e on-chain sono configurabili
separatamente.

| Provider Lightning | Configurazione |
| --- | --- |
| LNURL (predefinito) | lnurl |
| Blink | blink |
| LND | lnd |
| BTCPay Server | btcpay |
| Nostr Wallet Connect | nwc |

| Provider on-chain | Configurazione |
| --- | --- |
| XPUB (predefinito) | xpub |
| BTCPay Server | btcpay |

LNURL richiede un servizio LNURL-pay compatibile
con la verifica dei pagamenti (LNURL-verify / LUD-21).

I pagamenti XPUB arrivano direttamente agli indirizzi
derivati dal portafoglio Bitcoin del commerciante.
Le transazioni sono monitorate tramite un'API
compatibile con Esplora.

Una transazione nella mempool non è un pagamento
confermato. Per impostazione predefinita, l'intero
importo richiesto deve essere confermato prima
che l'ordine venga contrassegnato come pagato.

L'integrazione degli swap Boltz è stata dismessa.
I dati degli ordini storici vengono preservati.

### Integrazione Nostr

Le funzionalità facoltative comprendono:

- Autenticazione Nostr e storico degli ordini.
- Relay e identità del negozio configurabili.
- Identità NIP-05 e alias aggiuntivi.
- Commenti sui prodotti e testimonianze.
- Pubblicazione di post promozionali dei prodotti.
- Notifiche degli ordini tramite messaggi diretti Nostr.

Pubblicazione e notifiche richiedono configurazione
e autorizzazioni appropriate.

### Amministrazione

[Valutazione e prezzi](docs/artwork-pricing.md) è facoltativa. Mantieni i sats fissi, scegli un valore di riferimento privato o imposta un minimo. Puoi usare il coefficiente d’artista e controllare ogni conversione prima di confermarla. I clienti pagano solo in Bitcoin.

L'area amministrativa è disponibile in /admin.

- Gestione dei prodotti e delle immagini.
- Disponibilità dei prodotti e stato delle opere.
- Ordinamento del catalogo e prodotti selezionati.
- Contenuti e impostazioni grafiche.
- Gestione degli ordini, corriere e tracciamento.
- Notifiche facoltative via email e ntfy.

#### Editor visuale della vetrina

Accedi a `/admin` con il PIN amministrativo e apri **La vetrina**
(**Storefront** in inglese). L'area di lavoro affianca i controlli di modifica
a un'anteprima visuale in tempo reale del negozio.

- Seleziona una pagina o sezione, tra cui homepage, catalogo, About,
  Commissioni, spedizioni e piè di pagina.
- Modifica identità del negozio, loghi, tipografia, colori, navigazione,
  testi editoriali e prodotti in evidenza. Gestisci le lingue disponibili
  nelle Preferenze e seleziona la lingua da modificare dove previsto.
- Passa tra layout desktop e smartphone, aspetto chiaro e scuro,
  oppure espandi l'anteprima.
- Le modifiche ai campi visuali supportati appaiono nell'anteprima prima
  del salvataggio. Seleziona **Salva** per pubblicarle o **Annulla** per
  scartare quelle non salvate.

L'anteprima editoriale fa parte dell'amministrazione autenticata, anche
nelle normali build di produzione. Non attivare i flag globali della demo
`VITE_PREVIEW_MODE` o `PREVIEW_MODE` sul negozio reale per usare l'editor.
L'anteprima incorporata serve al controllo grafico, non a checkout reali,
mance Lightning, login Nostr o invio di richieste di commissione.
Gli embed esterni e alcuni contenuti Nostr sono intenzionalmente limitati.

Servi amministrazione e vetrina dalla stessa origine. Se aggiungi
intestazioni di sicurezza al reverse proxy, assicurati che consentano
l'iframe editoriale autenticato della stessa origine
(`/?atelierPreview=1`), senza disabilitare globalmente le protezioni
contro l'incorporamento. Se l'editor non si carica, controlla sessione
Admin, console del browser e intestazioni del proxy (in particolare CSP
e X-Frame-Options). Compila il client con `VITE_PREVIEW_MODE=false` in produzione.

### Tecnologie

React, Vite, Tailwind CSS, Node.js, Express,
SQLite, nostr-tools, Sharp e Vitest.

### Requisiti del server e hosting

Per un piccolo negozio scegli un server Linux sempre acceso con disco locale
persistente. Bancarella usa un processo Node.js attivo per controllare i pagamenti.
SQLite conserva ordini e immagini dei prodotti in `shop.db`. Salva copie coerenti
del database anche fuori dal server.

| Configurazione consigliata | CPU | RAM | SSD persistente |
| --- | ---: | ---: | ---: |
| Basso traffico, frontend compilato altrove | 1 vCPU | 2 GB | 20 GB |
| Piccolo negozio in produzione, compilazione ed elaborazione immagini sul server | 2 vCPU | 4 GB | 40 GB |

Sono stime per il solo negozio. Lascia spazio per la crescita del catalogo,
i backup e una copia della versione precedente. Se ospiti anche un nodo Bitcoin
o Lightning, calcola a parte le risorse necessarie.

<details>
<summary>Cosa abbiamo misurato su Debian 13</summary>

Il 13 dicembre 2026 abbiamo provato [`b69592e`](https://github.com/isolabellart/Bancarella/commit/b69592e062ff73db5f68285c9d8c7967b8e81cd9)
su Debian 13 x86-64 con Node.js 24.24.0 limitato a una CPU logica.
Il catalogo sintetico conteneva 48 immagini WebP da 1600 × 1200 pixel
(database di 62,3 MiB). Su tre avvii, i picchi di memoria residente del processo
Node sono stati di 379–396 MiB servendo pagine, miniature e immagini con quattro
richieste simultanee. Non abbiamo imposto un limite alla RAM. La misura esclude
sistema operativo, proxy, compilazione, caricamenti e pagamenti reali.

</details>

#### Hosting gratuito o economico

Canoni mensili indicativi verificati il 13 dicembre 2026. Controlla disponibilità
nella tua regione, rinnovo, imposte e costi di dominio, backup e traffico in uscita.

| Servizio | Costo mensile | Quando sceglierlo |
| --- | --- | --- |
| [Oracle Cloud Always Free A1](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | 0 € entro le quote gratuite | Per le prove. La disponibilità varia e Oracle può recuperare le istanze inattive. Verifica prima le dipendenze native su ARM64. |
| [OVHcloud VPS-1, Italia](https://www.ovhcloud.com/it/vps/) | Da 3,81 € + IVA (4,65 € IVA italiana inclusa) | 2 vCore, 4 GB di RAM e 40 GB NVMe. Una buona base per un piccolo negozio. |
| [Hetzner Cloud CX23](https://www.hetzner.com/cloud/) | [5,49 €](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/) + [0,50 € per IPv4 primario](https://docs.hetzner.com/cloud/servers/primary-ips/overview/), IVA esclusa | 2 vCPU, 4 GB di RAM e 40 GB di disco. Prezzi per Germania e Finlandia. |

Evita gli hosting per soli siti statici e i servizi con disco temporaneo.
Per esempio, [Render Free](https://render.com/docs/free) si sospende dopo
un periodo di inattività e perde le modifiche locali a SQLite a ogni riavvio
o nuova distribuzione.

### Installazione

Versioni Node.js supportate dall'applicazione completa:

- Node.js 22.22.2 o successiva della serie 22.x.
- Node.js 24.15.0 o successiva della serie 24.x.
- Node.js 26 o successiva.

Per una nuova installazione, dalla radice del repository:

    (cd server && npm ci)
    (cd client && npm ci && npm run build)

Creare la configurazione senza sovrascriverne
una eventualmente esistente:

    cd server
    umask 077
    test -e .env || cp .env.example .env

Modificare server/.env prima di avviare l'applicazione.

Configurare valori robusti e univoci per ADMIN_PIN
e SESSION_SECRET, il percorso del database e
i provider di pagamento selezionati.

### Configurazione dei pagamenti

Una configurazione tipica LNURL e XPUB utilizza:

    LIGHTNING_PAYMENT_PROVIDER=lnurl
    LNURL_LIGHTNING_ADDRESS=
    ONCHAIN_PROVIDER=xpub
    ONCHAIN_ENABLED=true
    ONCHAIN_XPUB=
    ONCHAIN_AMOUNT_TOLERANCE_PCT=0

Inserire il proprio indirizzo Lightning e lo XPUB
del proprio portafoglio.

Utilizzare un account dedicato con uno spazio di
derivazione nuovo per evitare il riutilizzo degli
indirizzi. Verificare rete, tipo di indirizzo e
indirizzi derivati con il proprio portafoglio.

Non fornire mai seed o chiavi private di spesa.

Le altre impostazioni dei provider sono documentate
nel codice e in server/.env.example.

BTCPay Server richiede URL, chiave API e identificativo
dello store. Configurare i permessi API necessari
e l'autenticazione dei webhook prima di accettare
pagamenti.

### Avvio del negozio

Dalla directory server/:

    npm start

Il server distribuisce client/dist ed espone le API
sulla porta configurata, normalmente 8080.

In produzione utilizzare HTTPS tramite un reverse
proxy come Caddy e un gestore di processi come PM2
o systemd.

Aprire /admin e completare la configurazione
prima di accettare ordini.

### Email per commissioni e contatti (SMTP)

La pagina pubblica Commissioni include un modulo che invia le richieste
a una casella controllata dal commerciante. Configura SMTP nel file
privato `.env` del server (vedi [server/.env.example](server/.env.example)).
Ad esempio, per un provider con invio SMTP autenticato e STARTTLS:

```dotenv
SMTP_ENABLED=true
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=shop@example.com
SMTP_PASS=
SMTP_FROM_NAME=Il mio negozio
SMTP_FROM_ADDRESS=shop@example.com
SMTP_ENVELOPE_FROM=shop@example.com
SMTP_COMMISSIONS_TO=commissions@example.com
```

Sostituisci tutti i valori di esempio con quelli del tuo provider e
inserisci privatamente la password SMTP o la password specifica
dell'applicazione. Per TLS implicito (di norma sulla porta 465), usa la
porta richiesta dal provider e `SMTP_SECURE=true`. Mantieni attiva la
verifica dei certificati TLS.

**`SMTP_COMMISSIONS_TO` è obbligatorio per recapitare le commissioni.**
Indica un singolo indirizzo destinatario, distinto nella configurazione
dal mittente e dalle email sullo stato degli ordini. Se lasciato vuoto,
l'invio non è disponibile anche quando SMTP è attivo. Il modulo di
contatto può rimanere visibile.

Bancarella usa il mittente e il destinatario configurati dal negozio;
l'indirizzo del visitatore è impostato come Reply-To. Il messaggio
contiene nome, indirizzo email e testo su righe separate. Premi Rispondi
nel programma di posta per rispondere direttamente al visitatore.

Dopo aver modificato `.env`, riavvia soltanto il processo del negozio
per caricare la configurazione. Invia una richiesta di prova dalla pagina
pubblica Commissioni usando i tuoi dati di test e verifica ricezione e
Reply-To. L'anteprima editoriale e la demo globale non inviano richieste
reali. L'accettazione SMTP non garantisce da sola la consegna nella casella.

Se compare "Impossibile inviare il messaggio. Riprova più tardi",
verifica l'attivazione SMTP, l'host, la modalità TLS, le credenziali,
il mittente, il mittente di busta e il destinatario delle commissioni.
Controlla i log del provider e la cartella spam senza esporre credenziali
o messaggi dei clienti. Il modulo verifica inoltre i campi obbligatori e
limita i tentativi a tre per IP e trenta globali ogni 15 minuti per processo
server. Evita invii di prova ripetuti. Mantieni `.env` privato e non
inserirlo mai nel repository.

### Sicurezza e backup

- Non committare file .env, credenziali o chiavi private.
- Proteggere accesso amministrativo e segreti di sessione.
- Eseguire backup SQLite tramite snapshot coerenti.
- Preservare immagini e dati persistenti del negozio.
- Verificare le procedure di ripristino.
- Compilare gli aggiornamenti fuori dalla directory live.
- Collaudare i pagamenti prima di accettare ordini reali.

### Stato dello sviluppo

Bancarella è in sviluppo attivo.

Le funzionalità devono essere validate sul relativo
branch prima di essere considerate pronte per
la produzione.

In ambiente isolato la versione `b69592e` ha superato
242 test automatici e la compilazione del frontend per
la produzione. Il collaudo dei pagamenti reali e del deploy
rimane una fase separata.

### Origini e licenza

Bancarella è un progetto derivato, sviluppato autonomamente a partire da
[MaviLabArt/BoltCanvas](https://github.com/MaviLabArt/BoltCanvas).
I crediti e le attribuzioni di copyright esistenti restano agli autori originali,
a IsolabellArt e ai rispettivi contributori; la cronologia Git documenta le modifiche.

Bancarella adotta la **GNU General Public License, versione 3 (GPL-3.0)** per
i propri contributi software e per il software combinato coperto dalla licenza,
nel rispetto dei diritti dei rispettivi titolari. Vedi [LICENSE](LICENSE).
BoltCanvas ha pubblicato la stessa licenza nel
[commit c06ae2d](https://github.com/MaviLabArt/BoltCanvas/commit/c06ae2d22283c181c14f6d1550ac557f235c40d8).
Lo sviluppo autonomo non comporta un cambio di titolarità del codice ereditato.

Bancarella contiene modifiche rispetto a BoltCanvas, documentate nella cronologia
Git con le relative date. I componenti di terzi mantengono le proprie licenze e
attribuzioni. La distribuzione di binari coperti deve rispettare la GPL, compresa
la disponibilità del sorgente corrispondente. I contenuti caricati dai commercianti
(comprese opere, fotografie e dati dei clienti) non sono concessi con la licenza
del software; non vengono concessi diritti separati su marchi o opere.
I diritti sulle risorse già presenti nel repository vanno valutati singolarmente.

La licenza upstream è stata verificata il 14 dicembre 2026. La copertura delle
revisioni ereditate e dei contributi di terzi deve essere confermata prima
della distribuzione indipendente. Vedi [verifica delle licenze](docs/licensing-review.md).

---

**Bancarella — Il tuo negozio. I tuoi Bitcoin. La tua libertà.**
