# Automatic shipping rates · Tariffe di spedizione automatiche

Optional, independent from artwork pricing. Existing sats tariffs stay unchanged until an administrator explicitly confirms a batch.

In Preferences → Shipping rates, enable shipping conversion to obtain the same verified exchange rate and reference currency as Valuation & Pricing. Choose Automatic for existing domestic, continent, country, fallback and product-specific rates, or convert all (up to 500 per batch). Enter the actual carrier cost in the reference currency, review the rounded sats, then confirm. Zero remains zero. Every successful rate refresh recalculates indexed shipping rates; the shared rounding step applies. The reference amounts are never public.

The existing shipping preset remains the way to create or remove destinations and product-specific exceptions. To change zone structure, first freeze automatic shipping rates in sats; then edit the preset, reload and explicitly convert the desired rates again. Existing automatic product overrides cannot be overwritten by the old product editor; use the shipping conversion panel or freeze that override first. Existing orphan overrides (zone no longer configured) remain untouched and are not indexed. Legacy zones must have unique stable IDs before conversion.

Checkout rechecks the selected destination, per-product overrides, quantity and accepted shipping total before starting either payment provider, including after asynchronous wallet/contact resolution. If changed, the customer must accept the new sats total; stale nonzero indexed rates prevent new invoices for affected destinations. Existing invoices/orders remain unchanged. No real payment is necessary to test the feature.

Each confirmed batch records a private SQLite backup. Restore checks batch ownership and zone identity; previous dynamic amounts are restored using the current verified rate. Freeze keeps current sats even if the feed is unavailable. Before disabling shipping conversion or changing the shared currency, freeze the relevant automatic rates.

Production: use isolated Studio and synthetic checkout tests, then separately authorize the release. Back up SQLite online and check integrity before migration. The two added tables are additive. Do not copy an old database over later orders. Mempool commercial-use terms remain to be verified before enabling the public feed for business use.

## Italiano

In Preferenze → Tariffe di spedizione, abilita la conversione, scegli Automatico e inserisci i costi reali del corriere nella valuta di riferimento. Le tariffe in sats vengono ricalcolate dopo ogni quotazione verificata, con arrotondamento condiviso. Conferma esplicitamente le modifiche; le tariffe precedenti sono ripristinabili. Per cambiare la struttura delle zone, fissa prima le tariffe automatiche in sats. Nessun importo fiat è visibile al cliente. Il checkout richiede conferma del nuovo importo se la spedizione cambia; fatture e ordini già creati non vengono modificati.
