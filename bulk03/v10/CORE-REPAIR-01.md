# 629 | Core repair 01

Draft review only. No deployment, external notification, D1 migration, credential change or live write. This report supersedes BULK-01.md for the production entry point.

## Source and compatibility

Commit bb1f7fc preserves the extracted Cloudflare production-entry.js module byte for byte at src/worker/production-entry.mjs. Compare the repair commit against bb1f7fc for the actual runtime differences. The previous three-line entry point is retained as src/worker/modular-entry.mjs for compatibility tests. The production module is self-contained and uses its own deployed chart renderer, strategy evaluator, controls and schedule. Changes to modular files alone do not change it. Regression tests compare shared repair functions to the production entry point.

|Artifact|SHA-256|
|---|---|
|Audited live module|84ec4c7602083221b34f8b9baaa3a19ef9038f063814d5850d0dadd48c3f7df9|
|Reviewed Worker|915f008ca0e1cf26f2a45531eea9ed26269d6293648f36118d9f2f053b5f12b7|
|Renderer section in both|7e408d9a6e7a7a0c68558b9f6a764b65c91d7386f6288af9f51249216ce2b9e9|

The source comparison checks the live SHA, unchanged strategy and indicator implementations, the WMA12C default, chart renderer, account controls, Web Push transport and scheduling sections. The remote source was downloaded again and still matched. The standard two grids remain 2880 × 2640 with a 1440 × 940 WAIT master or 1440 × 1220 event master. No font, layout, color, resolution or compression edits. The original optional chart settings remain available. A failed secondary group now uses the existing WAIT DATA rendering path.

## Changes

- WAIT has no standalone text or fallback. Invalid post-rounding stops produce WAIT with reason INVALID_STOP. The stop must be positive and strictly on the correct side. Nonfinite and zero risk are rejected.
- SL, TARGET and EXIT retain the original side, entry close, entry price, stop, target, net RR and event level. First barrier time is the hit candle's close in IST. Stop wins a same-bar tie. Closed plans do not remain active. Chart data still describe the current scan. Event time is identified separately in captions.
- TEST appears on manual text and every photo caption. Direct and queued transport require valid receipts. Failed writes with unknown outcomes are not replayed. Definite transient rejections retain the retry limit and delay. Permanent photo rejection cannot mark a partial job DONE. Legacy fallback jobs fail closed.
- Closed bars must be aligned and contiguous. Current bars are ignored at ingestion. Identical duplicates coalesce. Conflicting or malformed observations are rejected. Recovered reports use the original event candle for deduplication. The Worker owns automatic BTCUSD Telegram notifications even when another market is selected in the browser. A browser without a running Worker no longer emits independent automatic BTCUSD Telegram alerts. Manual tests and other markets remain separate.
- The dashboard saves only the controls advertised by the connected Worker and preserves unmanaged indicators, including AVWAP30M. The production rule set and settings schema were kept intact.

## Results

|Run|Passed|Failed|
|---|---:|---:|
|Prior PR suite from the audit|228|0|
|Unmodified live download, current offline compatibility checks|2|5|
|Repair suite including 21 added cases|249|0|
|Exact review copy, same seven offline checks|7|0|
|Alternative modular entry integration rerun, excluded from total|20|0|

The five failures on the live copy were WAIT, SL, TARGET, EXIT and manual TEST labeling. BUY and SELL passed before and after. The repair total is 256 checks, comprising the original 235 and 21 additional cases. Mock Telegram success responses now include receipts. Integration checks distinguish deployed and modular chart dimensions, persisted settings and upstream failure behavior. All transports used test doubles and database fixtures used local in-memory SQLite.

Run from bulk03/v10 with Node 24. The live input is the extracted JavaScript module without multipart boundaries. Choose a fresh output path.

```sh
node --test --test-isolation=none tests/*.test.mjs src/github/*.test.mjs src/worker/*.test.mjs
node scripts/review-production.mjs /tmp/live02.mjs /tmp/review-629.mjs
REVIEW_WORKER=/tmp/review-629.mjs node tests/bulk01.test.mjs
TEST_MODULAR=1 node src/worker/monitor.integration.test.mjs
```

## Modified files since ac26615

Paths relative to bulk03/v10 unless marked repository root.

- src/worker/production-entry.mjs, src/worker/modular-entry.mjs
- src/github/combinedPreview.mjs, src/github/reportPlan.mjs, src/github/telegramMonitor.mjs
- src/github/deliverySenders.mjs, src/github/sharedDelivery.mjs, src/github/telegramOutbox.mjs
- scripts/review-production.mjs
- src/worker/monitor.integration.test.mjs, tests/bulk01.test.mjs, tests/core-repair.test.mjs, tests/deliveryCoordinator.test.mjs
- index.html and v10-assets/dashboard.mjs at repository root
- CORE-REPAIR-01.md

## Remaining limitations

No real chat or device receipt was tested. Previously uncertain sends remain uncertain and were not retried. Existing mobile push failures, resource headroom and rendering optimization are outside this repair. The main branch manual deploy workflow pins a different commit and the disabled reference config has inactive flags and an empty cron list. Neither was changed or executed. They cannot be used as evidence of production-safe deployment. Keep the existing five-minute schedule, bindings, readiness flags and account locks intact. Recheck the live hash for any later changes before considering release.
