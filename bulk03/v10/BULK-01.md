# 629 alert review

GitHub main at 88b3ea3 lacks the full Worker. The review base is feature/delta-monitor at a51ea33. The connected Cloudflare account returned delta-monitor-pro-v10, modified 2026-12-17 01:32:02 UTC. Only the production-entry.js module was used for offline comparison. Its SHA-256 is pinned in scripts/review-production.mjs.

## Production differences

* Live already labels BUY / LONG and SELL / SHORT. The branch lacked these labels and the completed entry time. Both paths previously used the most recent scan candle for recovered stops and targets. Closing events now retain the original plan separately so they cannot reopen it.
* Live uses a different 629 renderer, summary, crossover metadata and five-minute VWAP projection. Its normal output is two 2880 × 2640 grids and a 1440 × 940 summary, extended to 1440 × 1220 on an event. GitHub has a different renderer and additional direction and recovery controls. Do not replace the live bundle with a full build from this branch. The offline review script applies only alert changes to the exact downloaded version. It preserves production rendering, strategy selection, push triggers and storage. Re-audit on any hash change.
* Standard settings use eight chart panels and the ten-timeframe master. Custom group, image, summary and mute settings still apply. The branch defaults to five-minute status when unspecified. Explicit saved switches remain in effect. A WAIT report has no standalone text, including after photo failure. Captions remain on photos.
* No SMT PRO renderer was available in accessible GitHub or Cloudflare sources. No font substitution, renderer edit, dependency, deployment, migration, secret change or external send was made.

## Offline checks

Run from bulk03/v10 with Node 24. Use an extracted production-entry.js module without multipart boundaries and a fresh output path.

```sh
node --test --test-isolation=none tests/*.test.mjs src/github/*.test.mjs src/worker/*.test.mjs
node scripts/review-production.mjs /tmp/live.mjs /tmp/review.mjs
REVIEW_WORKER=/tmp/review.mjs node tests/bulk01.test.mjs
```

The baseline had 212 passing and nine failing tests. Updated stale fixtures for the market key, chart groups, master timeframes and disabled-chart recovery. Final results were 228 passing and zero failing. Seven additional offline checks passed on the patched Worker copy using mock Telegram and real PNG encoding. Real Telegram delivery, the live scheduler and Cloudflare resource headroom remain unverified.

Local Node process measurements include module loading, synthetic histories, mock transport and PNG inspection. One BUY used 0.77 CPU seconds and peaked at 172 MiB RSS. The seven checks used 4.23 CPU seconds and peaked at 260 MiB RSS. Each live grid has a raw RGB buffer of about 21.8 MiB before compression. Node RSS includes runtime overhead and cannot establish isolate memory usage. Check actual Worker limits and profiling before release. No resolution increase.
