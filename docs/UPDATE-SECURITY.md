# Aggiornamenti / Updates · RC 6

The web-only installer accepts bounded assets or the built-in extension. The separate runtime supervisor switches complete pre-staged installations. Nothing downloads or runs uploaded shell commands. Both paths require trusted public keys, two distinct Ed25519 signatures, edition, channel, sequence, compatibility and expiry checks. Review release notes before reauthentication and choose an independent backup passphrase. Keep the verified backup off the host.

## Prova in ambiente isolato

Con Node 24, dipendenze installate dai lockfile e client compilato, eseguire come utente normale `node server/runtime-drill.mjs` e `node server/runtime-e2e.mjs`. Con pm2-runtime nel PATH aggiungere `--pm2` alla seconda prova. Usare solo dati temporanei. Il test costruisce tre installazioni, due chiavi usa e getta, una copia SQLite e configurazioni isolate. Verifica anche il rifiuto di un frontend incompleto.

## Procedura per un futuro rilascio autorizzato

1. Su host isolato preparare la build completa per OS, CPU e versione maggiore Node del destinatario. Usare i lockfile, includere le dipendenze del server e la build client. Nessun file di configurazione privato, DB o segreto nel pacchetto. Calcolare inventory() di runtime-release.js. Firmare offline il testo esatto del manifesto del test con due chiavi distinte. Conservare i sorgenti corrispondenti.
2. Predisporre un controller stabile esterno agli slot e le stesse radici pubbliche in server/update-keys.json del controller e degli slot. BC_RUNTIME_ROOT privato 0700, sottocartelle vN con manifesti adiacenti vN.json e stato iniziale come in runtime-e2e.mjs. DB_FILE e DOTENV_CONFIG_PATH assoluti, esterni, già verificati. Un solo processo proprietario non root, porta loopback sopra 1023. PM2 in fork singolo esegue server/runtime-supervisor.mjs del controller, mai due writer.
3. Precaricare il nuovo slot senza alterare quelli funzionanti. Verificare firme, inventario e sequenza in ambiente isolato. In Admin approvare con nuova verifica e backup. Il controller arresta il writer, controlla lo schema e verifica API e frontend del candidato. Un avvio incompleto richiede il ritorno allo slot sicuro. Se il controller si arresta, tenere l'ingresso chiuso, verificare stato e log e riavviare solo il controller.
4. Conservare il massimo numero di sequenza e il DB più recente. Il rollback cambia codice senza riavvolgere gli ordini. Per incompatibilità di schema fermarsi e riconciliare in quarantena. Non usare questa procedura per migrazioni di schema.
5. Revoca manuale in manutenzione. Bloccare nuove installazioni, verificare offline il massimo storico e le copie affidabili, sostituire le radici su controller e slot ricostruiti, rifare gli inventari, firmare di nuovo con le nuove chiavi indipendenti e provare il rifiuto delle revocate. Riprendere solo dopo verifica del recupero.

No production trust roots are shipped in the source candidate. See [the integrated channel guide](admin-channel.md) for the implemented HTTPS catalogue, signed archives, source bootstrap and consecutive dual-quorum root rotation. Synthetic trials do not certify a production deployment. This is not TUF: a compromised host restoring old local state remains outside the trust boundary. Keep the controller, trust roots, state and backups separately protected.
