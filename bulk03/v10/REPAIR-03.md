# 629 draft verification

Compared 6849597 with 92c23fa. The latter is the pinned application revision. No release, provider switch, database change, real alert or order was initiated. The PR targets feature/delta-monitor. Main and live services remain separate.

## PASS in local tests

- Node 24.22.3 baseline 262 + 7, candidate 279 + 7. Zero failed or skipped. The modular Worker repeat passed 20/20 both times. The 17 additions cover the rename, delivery, controls and isolation. All 26 strategies and WMA12C default retained. Auto orders remain off. Stop and fee calculations deferred.
- Dashboard, Worker clients, controls, scheduler and operations workflows use https://629.asstrades.workers.dev or the corresponding 629 API identifier. GitHub scheduler uses the triggering revision and distinguishes Cloudflare standby, STOP and missing credentials. Five-minute schedule preserved. Health now reads persisted state. Scan reuses historical indicator results.
- Mocked BUY/LONG and SELL/SHORT include entry, stop, target, estimated net RR and completed IST time. Actionable and closing reports use three images plus text. WAIT uses three images. Closing charts retain the trade plan. Missing levels no longer generate misleading comparisons. Restored authenticated current-status reporting and TEST labels.
- Stable push event identifiers and snapshot checks cover BUY, SELL, SL, TARGET and EXIT independently of crossover triggers. Scoped outbox access, receipt checks and uncertain-send handling reduce duplicate risk. Browser registration checks VAPID key compatibility and removes stale delivery credentials. Intercepted Chromium registration and stop passed. This does not establish device delivery.
- Worker comparison against the saved production snapshot passed protected-section and candidate digest checks. Workflow syntax and mocked release checks passed for normal, changed version, changed cron and lost binding scenarios. Manual release requires main, repository opt-in ALLOW_629_RELEASE, production environment and exact revision. No workflow dispatched.
- Read-only 529 comparison found maTextHD using interpolated 20×22 glyphs and 1900px variable-height PNGs. 629 retains integer-scaled 5×7 text, two 2880×2640 charts and 1440×940 or 1440×1220 summary. No font or renderer transplant. No changes to 529 or V7.

## Live findings

- PASS GitHub draft access, Cloudflare API and health HTTP 200, protected settings and subscription HTTP 401 without auth. Version 90f915e4-d9e6-416e-8f0e-5922bfd07223 served 100%. D1 indicated CLOUD_ACTIVE, 5m, Telegram and mobile enabled, recent scan and cron 2-59/5 * * * *. GitHub standby is expected. The old STOP_OR_NOT_CONFIGURED combines multiple conditions. Specific historical run and GitHub secret availability remain unverified.
- FAIL live health reports hardcoded STOP and disabled Telegram despite persisted settings. Three sampled scheduled executions exceeded CPU. Push ledger showed 187 failures and no success in the preceding 24 hours. Generic transport errors do not establish the root cause.
- PARTIAL Telegram outbox snapshot had 240 completed at part 3, 23 completed at part 4 and five uncertain. No uncertain message replayed. A delivery ledger does not prove recipient receipt.
- PENDING after separate approval only, verify scheduled CPU and health, review uncertain receipts before retry, validate device subscription and controlled end-to-end Telegram and mobile delivery. Main already uses the new scheduler URL but has an older checkout and two stale manual workflows. Reconcile the draft workflows when promoting to main. No live failover tested.

## Resources and reproduction

Three paired cold local Node runs with ten 500-bar series gave median scan CPU 755 to 451 ms, three PNGs 1964 to 1076 ms and peak process RSS 196428 to 197428 KiB. Timing varied, renderer output hashes matched. These are not isolate measurements or proof of CPU compliance. Historical D1 daily sample showed 4682 reads and 2434 writes. Outbox cleanup exists. No clear expiry found for claims and delivery ledger. No purge performed.

Run in bulk03/v10 with loopback enabled.

```sh
node --test --test-isolation=none tests/*.test.mjs src/github/*.test.mjs src/worker/*.test.mjs
REVIEW_WORKER=src/worker/production-entry.mjs node tests/bulk01.test.mjs
TEST_MODULAR=1 node src/worker/monitor.integration.test.mjs
```

## Modified files since 6849597

- .github/workflows/v10-background-research.yml
- .github/workflows/v10-background-scheduler.yml
- .github/workflows/v10-push-browser-test.yml
- .github/workflows/v13-activate-cloud.yml
- .github/workflows/v13-production-deploy.yml
- bulk03/src/core/constants.mjs
- bulk03/v10/REPAIR-03.md
- bulk03/v10/ci/629-production.yml.disabled
- bulk03/v10/dashboard/index.html
- bulk03/v10/dashboard/v12-scheduler-staged.yml
- bulk03/v10/scripts/review-production.mjs
- bulk03/v10/src/core/constants.mjs
- bulk03/v10/src/execution/autoHandoff.mjs
- bulk03/v10/src/execution/sharedRunLock.mjs
- bulk03/v10/src/github/chartUrl.mjs
- bulk03/v10/src/github/cloudCronControl.mjs
- bulk03/v10/src/github/cloudScanner.mjs
- bulk03/v10/src/github/cloudScheduled.mjs
- bulk03/v10/src/github/cloudTransport.mjs
- bulk03/v10/src/github/cronClient.mjs
- bulk03/v10/src/github/deliveryApi.mjs
- bulk03/v10/src/github/deliveryLedger.mjs
- bulk03/v10/src/github/manualReports.mjs
- bulk03/v10/src/github/persistentLedger.mjs
- bulk03/v10/src/github/pushSubscriptionApi.mjs
- bulk03/v10/src/github/remoteDeliveryLedger.mjs
- bulk03/v10/src/github/remotePushSubscription.mjs
- bulk03/v10/src/github/scheduler629.mjs
- bulk03/v10/src/github/sharedDelivery.mjs
- bulk03/v10/src/github/snapshotApi.mjs
- bulk03/v10/src/github/telegramClient.mjs
- bulk03/v10/src/github/telegramOutbox.mjs
- bulk03/v10/src/github/workerWebPush.mjs
- bulk03/v10/src/worker/production-entry.mjs
- bulk03/v10/src/worker/v13ControlAdapter.test.mjs
- bulk03/v10/tests/autoHandoff.test.mjs
- bulk03/v10/tests/bulk03.test.mjs
- bulk03/v10/tests/bulk19-24-integration.test.mjs
- bulk03/v10/tests/handoff15.test.mjs
- bulk03/v10/tests/persistent.test.mjs
- bulk03/v10/tests/remotePushSubscription.test.mjs
- bulk03/v10/tests/rename629.test.mjs
- bulk03/v10/tests/shared.test.mjs
- bulk03/v10/tests/sharedRunLock.test.mjs
- bulk03/v10/wrangler.production-reference.toml.disabled
- delta-cloud-settings.js
- index.html
- pro-hlc-review.html
- push-setup-v10.html
- push-setup.html
- v10-assets/core/constants.mjs
- v10-hlc-preview.html
- v12-remote-controls.js
