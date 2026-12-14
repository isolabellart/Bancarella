# Mac Studio candidate — 2026-12-14

Local test candidate only. Do not merge or deploy this branch to production: it uses a separate Studio profile, not a release configuration.

Includes PR #24 (catalogue search, bilingual artwork editor, responsive portrait layout, draft preview and collapsed shipping) at 39d543d and the two changed files from PR #23 at 1754969 (readable public artwork descriptions). Both source revisions had successful Linux CI. The discovery change is covered by tests; Studio serves the Vite shell, so it does not exercise the production HTML route in the browser.

No Deep Zoom (#25) or NIP-17 (#22) integration: both remain incomplete. License PR #26 is separate. No dependency changes.

## Local launch
Node 24 (at least 24.15), npm, Git. Stop any prior Studio with Ctrl+C in its own terminal. Create a fresh detached worktree from this candidate, not the existing development checkout. Never copy .env or production data.

Install in server and client with npm ci --ignore-scripts --no-audit --no-fund. Inspect audit results with npm audit --audit-level=high in both directories; stop on high/critical findings or audit failure. Rebuild only better-sqlite3 in server (npm rebuild better-sqlite3 --foreground-scripts). Verify the native better-sqlite3 and sharp imports before launching. Run client npm run test:run and npm run build, and server tests with a disposable DB_FILE, NODE_ENV=test, ENABLE_WEBHOOKS=false and DOTENV_CONFIG_PATH=/dev/null. Then run node server/studio.mjs from worktree root. Local store http://127.0.0.1:8080/ and admin http://127.0.0.1:8080/admin, PIN printed locally, never share it.

Studio uses separate ~/Library/Application Support/Bancarella/Studio-20261214/shop-studio.sqlite with synthetic seed data; verified timestamped SQLite backups are retained across restarts. Old Studio untouched. Loopback only, test mode, VITE_PREVIEW_MODE=true, restricted API, no real orders or notifications. Test search including hidden/archive, IT/EN and monolingual editor, title unchanged, unsaved preview, shipping disclosure, save/reopen, 320/390 px portrait and shop button, light/dark, image proportions. Check health and blocked checkout. No real payment or identity credentials. Native Mac validation and integrated CI remain required.
