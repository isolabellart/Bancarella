# Verifica in due passaggi / Two-step verification

In Sicurezza, conferma la password e scegli Configura 2FA. Scansiona il QR locale con Proton Authenticator o usa la chiave manuale. Conserva separatamente i dieci codici monouso. Conferma il salvataggio e inserisci il codice dell’app entro cinque minuti. Non allegare screenshot alle segnalazioni. Per una nuova operazione attendi un nuovo codice.

Standard TOTP, SHA-1, six digits, 30 seconds, one adjacent step tolerated, strictly increasing accepted counter. Login with password then TOTP or one recovery code. A recovery code cannot authorize a backup or reset a factor on the web. If both are lost, the local owner can replace the factor using a private terminal, the existing configuration and an offline verified snapshot. The operation must not be recorded. Never send anyone the QR, secret, configuration or codes. Real Proton device and synchronization tests remain manual.
