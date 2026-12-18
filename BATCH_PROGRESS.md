# Batch checkpoint — 2026-12-18
Read MASTER_BASELINE.md before continuing. Branch 629-bulk10c2. No research deployment yet.
- Batch 01 partial: inspected 629 research.mjs, backtester.mjs, indicators.mjs, selection.mjs. Only volume filter explicitly configurable in current backtester. 529 README found; same research path absent on default branch. V6 repo found; V8 location unresolved. Prior strategy settings/results not yet recovered.
- Batch 02 source committed cfd23fb601ca1d5c7b786c7c601efa42bdb6cf1c: v10-assets/engine/savedPresets.mjs. Named presets, deduplication, archive/replace and two primary slots. Untested.
- Batch 03 partial source committed 11fd2ec9c2e3dc89ad8f393df98afaa5d5fe39b5: research.mjs local browser preset save/load/archive/primary. No PC/mobile sync, full indicator settings, old imports, result persistence or separate dashboard yet. Untested.
- Next: recover prior presets and datasets without restarting downloads; add tests for preset library and UI, then applicable indicator controls and historical dataset reuse, remaining futures tests, options data availability/downloader, option chain/builder/backtest, dashboard modules, full regression and deployment. Do not alter live alerts yet.
- Existing production Worker V102 was previously deployed; research commits above are not deployed. Prior 312 passing tests were before these research changes and are not evidence of current regression success.
- No writes to 529/V6/V8; no Cloudflare or Telegram changes in these research batches.
