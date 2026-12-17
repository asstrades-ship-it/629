# 629 Bulk Repair 02

Draft review from 09dcbcc. The Worker candidate is commit 5b2a7490a4333b7daec053c1f5e6b395b3880ab1, SHA-256 `1ad780166a67c8cd3861cabcb55a66dde463c024fa740e1dec5a4803d5441af8`. The workflow and this report follow in a separate commit.

## Results

| Check | Before | After |
|---|---:|---:|
| Main offline suite | 249 passed | 262 passed |
| Standalone Worker review | 7 passed | 7 passed |
| Total distinct suite checks | 256 passed | 269 passed |
| Failed or skipped | 0 | 0 |

The alternate modular Worker run repeated 20 integration tests successfully. All 13 additions are in tests/consistency.test.mjs. The first development runs exposed a one-minute crossover with no five-minute history and a default label in filtered indicator text. Both were corrected. No existing tests were edited.

## Findings and changes

- Verified S01 through S26 including names against both copies of the catalogue and the standalone module. Each ID persisted individually through the monitor API in an in-memory SQLite fixture. The dashboard now reloads after unlock, checks saving against the Worker response and reports the selection. Omitting strategies preserves the saved list. Explicitly clearing the selection restores WMA12C. Multiple selections retain consensus and conflict handling. The default uses the chosen decision timeframe even when the report interval differs and applies the configured volume gate. Captions identify the selection. The separate foreground EMA study remains labelled local. The shared snapshot remains the source for the actual background decision.
- Daily VWAP resets at 00:00 UTC (05:30 IST). Chart, snapshot, crossover history, monitor strategy inputs, MA levels and backtest use completed five-minute HLC3 observations weighted by volume. A missing start or gap invalidates that anchor. A partial target candle or the first minutes after reset cannot borrow a prior session. The standalone reference window is limited to available five-minute history. Older VWAP crossings outside that window are unavailable. HLC source-specific overlays retain their own definitions.
- Verified 15m, 30m, 1h and 4h anchors. Five minutes is the source interval. No separate AVWAP5M series or control exists. The 30m anchor is a study and has no separate strategy ID. The backtester retains its supported 5m, 15m, 30m and 1h entry frames.
- Wilder ATR14 requires 15 completed observations. The dashboard now includes 2h and 6h anchors and avoids substituting another timeframe for trade risk. ATR backtests wait for valid positive ATR instead of assuming 1% of entry. ORIGINAL stops remain separate.
- Dashboard Master MA now uses eight levels including AVWAP1H and AVWAP4H. The summary separates the latest cross per pair into fresh and historical direction metadata while preserving aggregate direction and the existing image. Tested LONG, SHORT, MIXED, WAIT DATA, bullish and bearish crossings, strict breakouts, breakdowns, failed and held retests and repeated timestamps. No changes to individual strategy rules.
- Production section checks passed against the preserved Worker. No renderer, chart layout, font, D1 schema, cron, account, push, order or secret changes. Tests used fixtures only. No actual alert, production write, merge or deployment.

## Reproduction from bulk03/v10

```sh
node --test --test-isolation=none tests/*.test.mjs src/github/*.test.mjs src/worker/*.test.mjs
REVIEW_WORKER=src/worker/production-entry.mjs node tests/bulk01.test.mjs
TEST_MODULAR=1 node src/worker/monitor.integration.test.mjs
node scripts/review-production.mjs /tmp/live02.mjs /tmp/unique-review-copy.mjs
```

The last check uses the extracted original production module as input and requires an unused output filename. The preserved baseline is also available from bb1f7fc at bulk03/v10/src/worker/production-entry.mjs. Its SHA-256 is `84ec4c7602083221b34f8b9baaa3a19ef9038f063814d5850d0dadd48c3f7df9`.

## Deployment review and limitations

On main, .github/workflows/v13-production-deploy.yml line 21 still points to d2c4f6cffebdd064c0ab08e14e16682440dd967b. Its locked reference configuration disables cron and readiness flags. The independent v10-background-scheduler.yml line 47 pins 459fbfab701f405d3c90ebb6b35ab277bddc56c6. Neither historical workflow was changed.

The inactive ci/629-production.yml.disabled template targets the Worker only. It requires separate activation, a protected production environment with reviewers and a manual dispatch from main with the exact reviewed revision. No deployment permission or environment approval was tested. The dashboard release remains separate. The template checks the source digest, active and latest version, D1 identity, compatibility date, five-minute schedule and inherited binding inventory. It makes no trigger edits. The observed active version was 90f915e4-d9e6-416e-8f0e-5922bfd07223 at 100% with cron `2-59/5 * * * *`. If the baseline changes, reconcile again before repinning. If an upload succeeds but verification fails, review the new inactive version before any retry.

YAML, shell and embedded JavaScript syntax passed. Mocked checks covered success, live version drift, schedule drift and a missing binding. No live upload or delivery was tested. Browser controls were exercised with a DOM fixture. Production compatibility is based on read-only checks and local regressions.

## Modified files relative to 09dcbcc

Repository root
- index.html
- v10-assets/dashboard.mjs
- v10-assets/research.mjs
- v10-assets/engine/backtester.mjs
- v10-assets/engine/commonVwap.mjs

Under bulk03/v10
- src/engine/backtester.mjs
- src/engine/commonVwap.mjs
- src/engine/mtfCrossovers.mjs
- src/github/combinedPreview.mjs
- src/github/monitorStore.mjs
- src/github/mtfAlertScanner.mjs
- src/github/reportPlan.mjs
- src/github/telegramMonitor.mjs
- src/worker/production-entry.mjs
- scripts/review-production.mjs
- tests/consistency.test.mjs
- ci/629-production.yml.disabled
- CONSISTENCY-02.md
