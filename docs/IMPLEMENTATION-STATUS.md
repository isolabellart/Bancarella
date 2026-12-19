# RC 6 · 19 dicembre 2026 · laboratorio
PR 40, integration/rc6-20261219, da e7d9451 (tree 2e422bcbe68e03450c50a9ff3406b2fd9bd22c85). Conservare il bundle iniziale SHA256 64bf6f0485b482be35601a60524521eab64637bf46beae25553182886a158d79. Questa integrazione sostituisce le proposte sovrapposte per il collaudo. Nessun merge separato.

* Checkout Studio persistente con stock, ricevute, notifiche intercettate e riavvio. L'ordine va cercato nello stesso profilo v6. La demo statica resta senza scritture.
* Linux isolato, Node 24. Prove client 100 e server 224 nella fase di integrazione. Browser separati acquirente e Admin, carrello mobile, password, campioni statistici. Per i cambi successivi consultare la CI del commit effettivo.
* server/runtime-drill.mjs copre interruzione e conservazione delle vendite. server/runtime-e2e.mjs usa processi e file reali di prova. Attivazione dopo backup e ritorno alla versione precedente con HTML difettoso riusciti con Node. PM2 richiede socket locali, negati in questo ambiente. Controllare il job Linux. Nessuna chiave ufficiale e nessun aggiornamento remoto automatico.
* Ripristino da archivio cifrato di circa 101 MB con quarantena e riconciliazione. Nessun dato o servizio reale. Le testimonianze Nostr pubbliche selezionate e firmate sono disponibili anche nell'HTML iniziale entro il limite di attesa. Nessuna garanzia di indicizzazione.
* npm audit senza segnalazioni al controllo. node-domexception resta transitiva. Conservare i lockfile e riesaminare prima della distribuzione. Verifiche esterne, gestione delle chiavi, licenze e approvazione del titolare ancora richieste.

## Registro storico fino alla 5.0

# Bancarella · engineering log / registro tecnico

2026-12-18 · feature/recovery-admin-v5 · draft only.

Baseline d1173cd983dbdf435c614acc851f84a8351ac5cd (main). 72 remote refs including HEAD, no tags observed. Git bundle of all fetched refs verified and cloned in the isolated workspace, SHA256 52e39777ec938d817f94e5dae39aca671b7a53ea3db128c409cff30f1e544738. No production snapshot or deployment. LICENSE f288702d2fa16d3cdf0035b15a9fcbc552cd88e7. See licensing-review.md.

* P0 recovery gap. Studio alone has startup DB snapshots. DB_FILE is relative to server unless absolute. The actual live path and environment overrides require a local inventory before deployment. Settings, logos, images, derivatives, zoom tiles, pricing, Nostr, delivery, orders and XPUB state live inside SQLite. Include the effective dotenv file and optional LND certificate. The photo processing pipeline has no permanent copy of the input original. Preserve separate personal originals.
* P1 Admin cookie previously carried a signed admin flag with no server revocation, cleartext PIN in configuration. Add revocable sessions, step-up and optional TOTP. Treat same-origin content and server access as trusted boundaries requiring review before rollout.
* P1 Existing LNURL, XPUB, on-chain watchers, delivery retries, email, ntfy and Nostr must remain offline during recovery. No payment or notification during tests. No automatic stock release, address regeneration or resumption of a restored instance.
* P1 No authenticated release channel in baseline. Disable install when trust roots are missing. P2 No local analytics or integrated extension catalog in baseline.
* Node 24, npm ci without package scripts. Six bundled WASI entries inside the locked Tailwind package. Native hooks better-sqlite3 and fsevents. Initial audit server semver GHSA-rfgr-cjwv-66j6 moderate, client clean.

## Phase 1 · draft

The dedicated financial change is [PR 37](https://github.com/isolabellart/Bancarella/pull/37) at b28729a5ee8d1da50d8ef41bd354efebaf66ceee, independently based on main. CI 50222763327 passed. Integrate both only after combined testing. Baseline PR 35 had a cancelled Studio job. The generic demo was handled by PR 36 on its own branch.

Cloud tests exercise encrypted recovery after removal of a synthetic WAL source, bad credentials, truncation, tampering, links, certificate, sealed TOTP and conflicting code use. Linux Chromium exercised Admin backup download and upload, staging and OTP setup at widths 320/360/390/1440. Physical device, full-scale disk failure, credential rotation and owner emergency rehearsal remain due. No production authorization. No automatic restore over a running DB. Local tests use Node 24 and temporary HOME, DB_FILE and DOTENV_CONFIG_PATH.

References checked 2026-12-18
- https://www.sqlite.org/backup.html
- https://nodejs.org/docs/latest-v24.x/api/crypto.html
- https://www.rfc-editor.org/rfc/rfc6238
- https://pages.nist.gov/800-63-4/sp800-63b.html
- https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html
- https://github.com/advisories/GHSA-rfgr-cjwv-66j6

## 2026-12-18 · Integration rehearsal

PR 37 at 3639b89d641688fb07abfc99e22da644e858e6d2 passed run 50225561037. It reserves stock before invoice creation, retains receipts and holds conflicting late payments for review. Require real provider compatibility checks and a procedure for outstanding invoices before enabling.
PR 38 at 8ea97339b38b5234f321344f618138df61ec996e includes updates, analytics, participation fixtures and digital goods. 216 server and 100 client tests plus build and Studio passed in the corresponding Linux tree before the edition guard and HTTP probe changes. Separate PRs must also pass combined tests. A rehearsal branch is a test target only.

- Recovery. server/rehearse-recovery.py tested on isolated Linux, 96 synthetic 1 MiB tiles, one paid fixture, MFA. First run of the scenario with compatible client sources present measured 3.19 s for snapshot, 1.62 s for staging and checking bytes, 4.74 s cumulative through scripted reconciliation. The original fixture was deleted. Two independently verified pre-change archives covered reconciliation and local MFA replacement. This does not time DNS, wallet recovery, human review or data created after the last downloaded backup. The backend imports client/src modules. Keep the entire matched source tree.
- The SQLite edition marker blocks incompatible opens and the offline CLI checks settings before use. A held DB refuses startup. No automatic import into a running instance.
- Signed frontend slots and packing list exercised via Admin on Linux with ephemeral roots. Backend switching, enduring signing policy and production key bootstrap remain blocked. See UPDATE-SECURITY.md.
- Local Analytics, voluntary adoption protocol and versioned digital files have independent switches. No adoption transport shipped. No external traffic or payment test. No production deployment. See OWNER-ACTIONS.md for gate checks.

## Joint review · PR 39

Joint tree 8e49f7946305047bc76c061eef0c2679a68c18ce, integration/work-v5-20261218 at 97767783785b3b250e79664d386b0de82cd17bf6. Linux Node 24.24.0, locked installs without lifecycle scripts. 223 server tests and 100 client tests passed, Studio smoke and Vite passed. Real browser rehearsal of signed web installation, explicit rollback, failed probe, packing list activation and removal with 5 snapshots. No external checkout. Vite still warns about chunk size and mixed NIP-19 imports.

CI 50263320164 exceeded 5 seconds during the first server import in the pending-provider regression. A test-only correction budgets fixture creation separately and imposes a 2 second HTTP response timeout and 3 second deadline. All 13 payment HTTP tests passed locally after the change. The offline rehearsal now carries matching installed module dependencies into the second installation. Release remains blocked pending all gates and human approval.
