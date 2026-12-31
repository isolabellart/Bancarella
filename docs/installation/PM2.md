# PM2 installation contract — all editions

Validated on Debian on 2026-12-31, core `186aa408960919e4d29f71cd69dcefcfa11ba4c4`, Node 24.22.1, isolated PM2 runtime with synthetic signed Free and Master packages.

Every PM2 installer (Free, Plus, Master, Easy Setup) MUST generate the supervisor application configuration with these properties:

```js
{
  exec_mode: 'fork',
  instances: 1,
  treekill: false,
  kill_timeout: 60000
}
```

The script must be the bootstrapped runtime supervisor, not the HTTP worker. Preserve the installation-specific working directory, environment and runtime root. Do not copy laboratory paths or credentials. The supervisor owns the worker lifecycle: DRAIN/DRAINED, SIGTERM, durable QUIET fence. PM2 must not signal the worker tree independently. The 60-second timeout allows the supervisor's 30-second acknowledgement and 15-second worker exit windows plus margin. Use a short private PM2_HOME in isolated tests to avoid Unix socket path limits. Do not change a running production PM2 configuration without owner authorization.

Observed laboratory results: Free→Master through Admin, backup before download, protected private updates, Master Control Center, successful shutdown/restart, encrypted restore in HOLD, sessions cleared, queue held, 17 original tables and staged copy unchanged. Live shop HTTP 200. Previous 15-second/tree-kill configuration did not reach QUIET. The successful test used autorestart:false; production restart policy requires its own validation. No real payments or production deployment were performed.

Release gate: integrate these settings into every actual installer and verify generated configuration and graceful stop/restart on the final SHA. This record is not itself an installer implementation or release authorization.
