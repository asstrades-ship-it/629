CREATE TABLE IF NOT EXISTS v10_latest_snapshot (
 account TEXT NOT NULL CHECK(account='ASSTRADES'),
 market TEXT NOT NULL CHECK(market IN ('BTCUSD','ETHUSD','SOLUSD','XRPUSD','XAUTUSD','SLVONUSD','OILUSD')),
 tf TEXT NOT NULL CHECK(tf IN ('5m','15m')),
 candle_ts INTEGER NOT NULL,
 generated_at INTEGER NOT NULL,
 payload TEXT NOT NULL CHECK(length(payload)<=200000),
 PRIMARY KEY(account,market,tf)
);