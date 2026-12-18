# Recupero offline / Offline recovery

Perdita del server. Su una macchina isolata usa una copia già disponibile del software compatibile con le dipendenze verificate. Terminale privato dell’utente proprietario, senza privilegi root. Nessuna password sulla riga di comando.

```sh
node server/recovery-cli.mjs verify /absolute/archive.bcbak
node server/recovery-cli.mjs stage /absolute/archive.bcbak
node server/recovery-cli.mjs inspect /absolute/restore-directory/.env
```

Staging recovers data only. Do not start a second store. Compare actual wallet receipts and mempool, all issued addresses and highest XPUB index, provider records, pending webhooks, failed requests, stock, late payments and credentials after the snapshot. Never reuse an address. Investigate gaps with original records, including reservations and historical notifications. If unresolved, keep checkout stopped. Preserve the old instance offline. Rotate compromised credentials before exposure.

Only after manual reconciliation and a separate operator approval, the local command `node server/recovery-cli.mjs reconcile /absolute/restore-directory/.env` takes a fresh backup and can lift the DB lock. This does not start services. It rejects pending and review orders. No automated wallet reconciliation. Check configuration paths, DNS, TLS, PM2, SMTP, identity and provider settings independently. Validate /api/health, Admin login, product visibility and checkout offline before a separate cutover. Regenerate recovery codes. Do not resume historical deliveries. Studio backups can only be staged in Studio. Actual recovery point depends on the latest surviving copy. Actual downtime includes external reconciliation and cannot be inferred from local tests.
