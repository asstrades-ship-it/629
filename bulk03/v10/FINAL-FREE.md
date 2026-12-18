# 629 Cloudflare Free release approval

Pending approval for the Worker module only. Keep the current Worker 629, Free plan, CLOUD_ACTIVE, five-minute settings and cron `2-59/5 * * * *`. No PC, Actions scanner, migration, secret change, new trigger or PR merge is required. Research only. Auto orders OFF.

## Verified before approval

- Current version `90f915e4-d9e6-416e-8f0e-5922bfd07223` at 100% matches the pinned rollback baseline. Existing CONTROL_DB and compatibility date 2026-12-13 matched. Six ASSTRADES uncertain records had zero retries. Never replay them.
- Only release `bulk03/v10/src/worker/production-entry.mjs` from `b6c5ceb6b18ae34cf3852e3bd18548a052320ff4`, SHA-256 `949e81c33782edcf50add112bdc709665e1360bde775374979b25b794062bb20`. Later draft CI work did not change the module. Preserve all existing bindings and routes. Do not use a branch tip as the release artifact.
- The owner confirmed three Telegram TEST images and mobile push on Android. No further real tests requested.

## Accepted operational limitation

Cloudflare Free CPU exhaustion can interrupt a scan or leave an alert incomplete. A previous production sample had 8 exceededCpu outcomes in 24 scheduled invocations. This is not a measured missed-alert rate or a guarantee of future frequency. A five-minute cron does not guarantee five-minute delivery. The owner accepted this risk. No paid plan or alternative scheduler is part of this release.

After separate approval, recheck baseline, bindings, active settings and module digest before publishing. Stop the release if they drift. Verify the active version, trigger, settings and next natural scans without manual sends. If the release introduces a regression, restore the prior version without changing D1, replaying messages or starting a second scheduler.

## Optional Windows preparation

With Node.js 24 installed and the reviewed draft checked out, run this from the repository root in PowerShell when convenient.

```powershell
node .\bulk03\v10\scripts\hybrid-ci.mjs
```

This exercises the local scanner and chart renderer once with synthetic SELL data and simulated transports. It requires no credentials and does not send alerts or take ownership. No startup task or heartbeat switch is enabled. Any future live Windows handoff needs separate validation and approval.
