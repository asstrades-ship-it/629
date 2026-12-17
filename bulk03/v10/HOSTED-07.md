# 629 hosted validation · release on hold

The colour-only application revision b6c5ceb6b18ae34cf3852e3bd18548a052320ff4 supersedes e5eea1a. The pinned Worker SHA-256 is 949e81c33782edcf50add112bdc709665e1360bde775374979b25b794062bb20.

## Completed

- Exact opaque #0000FF bullish and #FF0000 bearish bodies, wicks and volume. The dashboard volume bars previously used 28% opacity. The Telegram renderer previously used green for up candles. No changes to strategies, calculations, layouts, overlay colours or settings.
- 26 affected checks passed. All nine historical PNGs compared against e5eea1a. Every changed pixel went from green candle colour to blue. All three MTF summaries were unchanged. Release digest and simulated workflow guards passed. No full audit repeated.
- Cloudflare Preview on the 629 account with compatibility date 2026-12-13, a separate validation entry point importing the pinned Worker, disposable credentials, intercepted transports and isolated staging D1 tables. Invoked the scheduled handler with the five-minute cron string. Production stayed CLOUD_ACTIVE, tf 5m, cron 2-59/5 * * * *, expected D1 binding. No additional live trigger. No production writes. All six production uncertainty records remain at zero retries.
- A successful hosted run of each case scanned ten frames, produced three PNG payloads and one simulated push, and suppressed a repeated scan. BUY and SELL added one simulated text. WAIT sent only images to the mock Telegram service. Auto orders OFF.
- Existing [GitHub Telegram text test](https://github.com/asstrades-ship-it/629/actions/runs/50013945661) completed successfully. This confirms HTTP success for the configured text sender only.

## Still blocked

- Hosted CPU from Cloudflare logs was 784 ms WAIT, 594 ms BUY, and exceededCpu at 651 ms on the first SELL. The isolated test outbox stopped at part 3. No part was replayed. A fresh SELL in separate staging tables with setup outside the measured request passed at 925 ms. A pass after an overrun does not prove reliable headroom. Preview HTTP invocation limits may differ from scheduled limits. No candidate CPU change made under the colour-only instruction.
- No usable heap profile. Cloudflare reported no recent execution to profile, and invocation logs omitted memory. Peak memory and margin unknown.
- Automatic review denied transferring production Telegram and VAPID bindings to Preview. No such credentials were copied. The isolated push check used disposable keys. The existing one-shot mobile workflow is absent on main and GitHub rejected its dispatch with HTTP 404. No real mobile push or real chart set was sent. These require an approved sender with the configured recipient, without transferring production secrets to a new environment.
- Keep the release gate closed until resource headroom and real notification delivery are verified. Production deployment still requires separate approval.
