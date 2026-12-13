# BULK-03 final local-testing package — ASSTRADES only

This consolidates Recovery RC; it is not a production release. No functional code changes in this packaging step. Live Telegram and orders remain disabled. Do not copy into an existing production repository or deploy the included Wrangler configuration.

## Windows local check
1. Extract the ZIP into a new empty folder, for example D:\DELTA-BULK03-LOCAL. Keep the existing application untouched.
2. Open Command Prompt in that folder. Use Node.js 22.
3. Run `node --version` and `npm test`. No credentials or npm install are required for these tests.
4. To view the static dashboard locally, run `python -m http.server 8765 --bind 127.0.0.1` and open http://127.0.0.1:8765/dashboard/ . This does not provide a running Worker API; do not enter production credentials.
5. Stop the local server with Ctrl+C.

## Rollback
No production changes are required for this local check. Close the local server and retain or remove only the new extracted folder. Do not delete existing Workers, repositories, D1 databases, ledger files or secrets. Production rollback must be planned separately after inspecting the original source and backing up data/configuration.

## Release gates
- Real historical Delta data and live API verification.
- Actual mobile browser and Worker API testing.
- Original production comparison and migration compatibility.
- Real shared GitHub branch and permissions, cross-runtime concurrency, scheduled failover and recovery. Slot arbitration is research only; a missed slot does not prove Cloudflare stopped. Manual stale-lock recovery requires verified cessation; D1 recovery remains separate.
- Actual authorized Telegram test; scanner transport is hard-disabled in this package.

Do not push the included scheduled workflow to production. Tests are fixture/mock tests, not proof of live operation or trading profitability.
