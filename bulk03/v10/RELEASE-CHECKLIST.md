# ASSTRADES release candidate — research only

Default STOP_ALL, live Telegram hard-disabled, auto orders disabled. No production deployment authorized.

## Before release
- Compare against original production source and back up D1 and Worker configuration.
- Verify the dedicated GitHub ledger branch and permissions from both runtimes; never reuse SMT credentials.
- Confirm Cloudflare stopped and drained before manually enabling GitHub. Automatic failover is not implemented; a failed health check is not proof of shutdown.
- Verify live Delta candles, historical backtest and mobile browser controls.
- Test Telegram transport with authorized ASSTRADES credentials in an isolated test environment; current scanner adapter cannot send.
- Verify rollback and database compatibility before any migration.

## Local verification
Run `npm test` with Node 22. No credentials required. Tests are fixtures/mocks, not proof of live delivery or profitability.
