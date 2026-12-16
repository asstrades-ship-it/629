# Delta manual Telegram reports

This candidate adds an authenticated POST to /background/telegram-report on the Delta Worker. It uses the existing control token and ASSTRADES bot check. The dashboard remembers only manual chart selections. Scheduled settings, strategies, D1 writes and the legacy text test are unchanged.

The production source diverged from the GitHub Worker branch. Use the production-entry.js part of the archived multipart response for Cloudflare version 8bf31fba-1e65-4856-a794-fe7acc2397e8 as base.mjs outside Git. Preserve its exact bytes. The builder checks SHA-256 before applying the changes.

From the repository root run these commands with Node 24 and Playwright available.

    node reports/build.mjs ../base.mjs ../candidate.mjs
    node --check ../candidate.mjs
    node reports/test.mjs ../candidate.mjs
    node reports/browser.cjs

Both test suites mock network access. A production check must confirm one Telegram message ID with photo metadata per timeframe. After a timeout or partial delivery check the destination before retrying. The dashboard sends a summary plus one photo per timeframe.

Current calculations use Delta's engine. Support and resistance use the previous 20 closed bars. A retest requires a close outside that range followed immediately by a touch and close back on the breakout side. These are provisional rules pending approved SMT module identification. The individual chart choices are WMA12, WMA144, EMA21, EMA50, EMA200 and daily VWAP. ATR, RSI, ADX and relative volume are caption values. This candidate does not change scheduled chart selection.

Cloudflare candidate b190e720-f30d-48b3-8e0b-77a09297b63b was uploaded without activation. Before activation, reconcile the approved modules and verify the base deployment again. Keep the previous version available for rollback. Do not run the historical locked deployment workflow to activate this build.
