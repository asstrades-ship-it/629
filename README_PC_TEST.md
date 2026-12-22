# 629 local validation

Use Node.js 24 LTS with built-in SQLite and Git. No npm install, account, token, Cloudflare binding or Telegram login is needed. Use a clean directory. Do not run the default npm test command while backtesting is on hold.

## Windows CMD

```bat
git -c core.autocrlf=false clone --single-branch --branch 629-bulk06-entry-exit https://github.com/asstrades-ship-it/629.git 629-check
cd 629-check
git rev-parse HEAD
RUN_629_ALL_TESTS.cmd
```

For an existing clean test clone, use `git pull --ff-only origin 629-bulk06-entry-exit` on that branch. Individual commands from the repository root are `RUN_629_CANDLE_AUDIT.cmd`, `RUN_629_ALERT_TEST.cmd` and `RUN_629_CPU_CHECK.cmd`. Use `node bulk03/v10/scripts/pc629.mjs offline` for offline suites and the local benchmark only.

## Codespaces or terminal from repository root

```sh
git switch 629-bulk06-entry-exit
git pull --ff-only origin 629-bulk06-entry-exit
node --version
node bulk03/v10/scripts/pc629.mjs all
```

The modes are all, offline, candles, alerts and cpu. To request the exact 22 December 2026 02:30 IST close from public history run
`node bulk03/v10/scripts/pc629.mjs candles --historical`.
An optional `candles --capture DIR` replays saved Delta JSON files named MARKET-TF.json and a file named at containing cutoff Unix seconds. Captures are local and excluded from the repository. Replay cannot verify the original request URL.

## Results and scope

Each run writes reports-629/UTC-time/report.json, matrix.csv and report.txt. Exit 0 means the requested checks passed, 1 means failure and 2 means incomplete candle evidence. Inspect the matrix even if the command exits 2. NOT TESTED means the mode omitted the check. WAIT DATA covers missing, incomplete, stale or unavailable history and zero-volume or incomplete anchors. FAIL includes symbol, timestamp, OHLCV, chart and indicator mismatches. Reports include HEAD, so use a clean checkout.

All runs the offline bundle, modular Worker checks, three local scan and Page 1 render samples, then the public candle audit. Offline tests use fixtures, local loopback servers, mock transports and temporary SQLite. Six backtest-related cases are excluded. No scheduler, production D1, order or notification endpoint is needed. CPU is local Node process time and memory is process peak RSS, including runtime overhead. These measurements cannot certify Cloudflare limits.

Live candles use only public HTTPS GET requests to api.india.delta.exchange, three at a time. Every market and resolution is requested natively. No synthetic bars or lower-timeframe replacements are used. The current bar is discarded. The audit compares each completed row and the latest indicator values with independent calculations, including common five-minute anchored VWAP. Markets without returned symbol metadata are identified by request, not an independently signed response. The mock report uses candidate defaults and does not access saved account settings. The matrix does not authorize these markets or timeframes for entry alerts.

## BULK 09 operational checks

Use Node 24 LTS. The four existing CMD launchers are unchanged. The all and alerts modes include the market routing, scheduler lease, sizing, GST, snapshot, retest, target and recovery cases. These use local SQLite, test product quantities and mocked notification recipients. They do not validate live exchange permissions.

For a separate current public product check, run this from the repository root on Windows or Codespaces.

```sh
node bulk03/v10/scripts/pc629.mjs products
```

Live all and candles modes also run the product check. The historical and capture modes omit current metadata because today's terms cannot establish historical contract terms. Read products.csv beside matrix.csv and report.json. Missing lot size or minimum order size results in WAIT DATA and exit code 2 even when candle checks pass. Never replace a missing minimum with a guessed value. Product data comes from https://api.india.delta.exchange/v2/products/{symbol}. The integer derivative contract quantity type is documented at https://docs.delta.exchange/.

The scanner models a maximum 20x leverage subject to tighter exchange limits, caps notional at the first leverage tier, and retains the research assumptions of INR 10,000 capital, INR 500 risk, INR 85 per USD, 0.02% adverse exit slippage and 24 hours of estimated funding using annualized product funding. Both taker commissions include 18% GST. It does not query private account-specific fee tiers or predict future funding.

Scheduler diagnostics use wall milliseconds and data request counts. CPU and memory are null when unavailable. The local CPU check is a single historical SELL scenario and Page 1 render, not a seven-market Cloudflare benchmark. Do not enable extra markets to test production. Before rollout check the installed D1 snapshot market constraint and availability of v10_background_events, without changing existing records.
