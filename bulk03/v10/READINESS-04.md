# 629 production readiness · hold release

Review of cf76a06 against pinned d078105. No production writes, secret changes, provider switches, real test alerts, merge or deployment. Auto orders remain OFF. All 26 strategies, WMA12 CLOSE default, MA settings, alert frequency, risk, stop and fee rules are unchanged. SMT 529 and V7 unchanged.

## Verification

| Scope | Outcome |
|---|---|
| Regression | PASS 293 main + 7 standalone + 20 repeated modular integration checks. All 306 previous checks and 14 new checks passed. Zero skipped. |
| Worker review | PASS compared saved live module with the candidate, including unchanged strategy, colours and plot code. Cloudflare reported the same live version at 100%. |
| Release guards | PASS syntax, source SHA and simulated success, version drift, cron drift and missing binding. No workflow was dispatched. |
| Cloudflare status | PASS locally. Live health still incorrectly reports STOP. The draft reads ASSTRADES settings in both handlers. A notification read failure no longer hides scheduler ownership. No change to five-minute cron or GitHub standby. |
| Push | FAIL live. PASS local encryption, signing, diagnostic access, failure redaction and simulated transport. Provider acceptance and device display pending. |
| Telegram | PASS duplicate suppression locally. Receipt status unresolved for six production writes. |
| Scheduled CPU | FAIL live overrun sample. Faster local scan, larger images. Cloudflare headroom unverified. |

### Why push failures are still unresolved

The prior 187 failures were a moving 24-hour sample. Read-only D1 snapshot on 17 Dec 2026 around 07:53 UTC showed 195 failed and 14 sent across retained history. 191 failed and none succeeded after the current subscription update. This is a correlation. The active FCM record has expected encoded lengths (87 and 22), no recorded expiry and both VAPID bindings present. This cannot establish key ownership, curve validity, revocation or FCM acceptance.

Confirmed diagnostic defect in the deployed workerWebPush and deliverResearchEvents functions. The sender throws PUSH_HTTP_<status> without statusCode. The ledger records FAILED and logs collapse unrecognized errors into TRANSPORT_ERROR. Production traces were disabled. No historical provider response was recoverable. No basis to assign those failures to a particular VAPID key or expired device.

In the draft, POST failures preserve numeric HTTP status. Key validation, encryption, expiration, timeout and network failures have separate safe codes. Tests verify ES256 and independently decrypt the AES-128-GCM body using synthetic receiver keys. The authenticated GET /background/push-subscription?check=crypto uses a fixed local mock transport. It exercises actual signing, verification and subscription encryption when run inside the candidate Worker. It never sends, returns credentials or changes a subscription. This endpoint is unavailable on the deployed version.

### Reconciliation · ASSTRADES 5m

| UTC creation date and time | Unconfirmed part, zero-based | Prior confirmed parts |
|---|---:|---:|
| 2026-12-16 15:32:28 | 0 | 0 |
| 2026-12-16 18:27:28 | 0 | 0 |
| 2026-12-17 04:37:28 | 0 | 0 |
| 2026-12-17 04:52:28 | 0 | 0 |
| 2026-12-17 06:57:28 | 1 | 1 |
| 2026-12-17 07:47:29 (additional) | 2 | 2 |

All six had zero retries, empty payloads and UNCERTAIN state. CPU overrun log entries occurred within 20 seconds of the final two rows. This is consistent with interrupted writes but does not establish receipt. No reliable Telegram message IDs or destination history were available. Leave all six unresolved and never replay. Compare existing destination history by time if separately authorized. Live 24-hour cleanup may remove these rows before rollout. The draft retains uncertain keys beyond normal cleanup, clears stale SENDING payloads and claims only READY parts. No automatic expiry for ambiguous keys. Monitor their count. Never restore an expired claim by requeuing an old scan.

## Rendering and resources

An independent 20×22 alpha mask renderer uses bilinear interpolation and the old character advance and bounds. Redistribution rights for 529 assets were unverified, so these masks use DejaVu Sans Mono Bold with its license embedded. No 529 code or glyphs copied. The PNG checksum uses a lookup table. The six synthetic fixtures use the same 500 candles per timeframe and fixed clock.

| Preview | Before | After |
|---|---|---|
| Chart 1 · 2880×2640 | [Original](previews04/before-1.png) | [Interpolated](previews04/after-1.png) |
| Chart 2 · 2880×2640 | [Original](previews04/before-2.png) | [Interpolated](previews04/after-2.png) |
| Summary · 1440×940 | [Original](previews04/before-3.png) | [Interpolated](previews04/after-3.png) |

Daily, 1h and 4h anchors use fixed UTC multiples equivalent to their IST boundaries. The benchmark deep-compared complete preview data across ten frames. No strategy, indicator or signal difference. A dashboard parity check initially failed and passed after both shared copies were synchronized.

Five warmed, alternating Node CPU runs after one warm-up pair gave median scan 149 → 115 ms, three PNGs 591 → 622 ms and combined 696 → 723 ms. Three separate cold process pairs gave median scan 514 → 414 ms, peak RSS 197384 → 199168 KiB. The PNG set grew from 412285 to 1070777 bytes. Scan CPU improved. End-to-end CPU improvement was not established. These process numbers are not Cloudflare isolate measurements.

From bulk03/v10 with Node 24.22.3 and full branch history, use a temporary baseline file for comparison.

```sh
node --test --test-isolation=none tests/*.test.mjs src/github/*.test.mjs src/worker/*.test.mjs
REVIEW_WORKER=src/worker/production-entry.mjs node tests/bulk01.test.mjs
TEST_MODULAR=1 node src/worker/monitor.integration.test.mjs
baseline=$(mktemp)
git show cf76a06:bulk03/v10/src/worker/production-entry.mjs > "$baseline"
node scripts/compare04.mjs "$baseline"
```

## Approval and rollout

1. Keep the release switch off. Recheck version 90f915e4-d9e6-416e-8f0e-5922bfd07223, D1 binding, secret names, cron and draft-to-main workflow differences. Stop on drift.
2. After separate approval, exercise a restricted candidate with no cron, fixture data, no external notification routes and no production writes. Measure repeated WAIT and actionable three-image CPU against the actual account limit. Require headroom and zero overruns before production. The current manual release job routes 100% and must not be used for staging.
3. Only with appropriate approval for candidate access to the existing bindings, run the authenticated no-send check. On key or subscription failure, stop. Do not rotate secrets or replace subscriptions automatically.
4. After explicit test authorization, use an isolated test device and chat for one labelled TEST event each and check receipts, device display and duplicate suppression. Investigate 401/403 for VAPID and origin, 404/410 for revoked registration, 429/5xx for service limits. Never automatically retry an ambiguous send.
5. Require separate merge and release approval. Keep one Cloudflare scheduler and GitHub standby. Check health, completed candles, CPU, push ledger, Telegram part counts and auto orders OFF every five minutes through multiple scans. Stop on new uncertainty, duplicate, CPU error or delivery failure. With rollback authorization restore the recorded prior Worker version, verify binding and trigger continuity, and do not replay scans or roll back D1.

## Changed files

- .github/workflows/v13-production-deploy.yml
- bulk03/src/core/istTime.mjs
- bulk03/v10/READINESS-04.md
- bulk03/v10/ci/629-production.yml.disabled
- bulk03/v10/previews04/after-1.png
- bulk03/v10/previews04/after-2.png
- bulk03/v10/previews04/after-3.png
- bulk03/v10/previews04/before-1.png
- bulk03/v10/previews04/before-2.png
- bulk03/v10/previews04/before-3.png
- bulk03/v10/scripts/compare04.mjs
- bulk03/v10/scripts/review-production.mjs
- bulk03/v10/src/core/istTime.mjs
- bulk03/v10/src/github/DejaVu-LICENSE.txt
- bulk03/v10/src/github/chartLabels.mjs
- bulk03/v10/src/github/deliveryLedger.mjs
- bulk03/v10/src/github/pushSubscriptionApi.mjs
- bulk03/v10/src/github/telegramOutbox.mjs
- bulk03/v10/src/github/workerChartPng.mjs
- bulk03/v10/src/github/workerWebPush.mjs
- bulk03/v10/src/worker/legacy-production.mjs
- bulk03/v10/src/worker/production-entry.mjs
- bulk03/v10/tests/core-repair.test.mjs
- bulk03/v10/tests/readiness04.test.mjs
- v10-assets/core/istTime.mjs
