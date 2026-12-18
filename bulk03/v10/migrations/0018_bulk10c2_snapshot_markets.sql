-- BULK10C2: widen the existing snapshot market constraint, preserving every row.
-- Apply through the D1 migration runner as one atomic migration after 0017.
CREATE TABLE v10_latest_snapshot_bulk10c2 (
 account TEXT NOT NULL CHECK(account='ASSTRADES'),
 market TEXT NOT NULL CHECK(market IN ('BTCUSD','ETHUSD')),
 tf TEXT NOT NULL CHECK(tf IN ('5m','15m')),
 candle_ts INTEGER NOT NULL,
 generated_at INTEGER NOT NULL,
 payload TEXT NOT NULL CHECK(length(payload)<=200000),
 PRIMARY KEY(account,market,tf)
);
INSERT INTO v10_latest_snapshot_bulk10c2(account,market,tf,candle_ts,generated_at,payload)
SELECT account,market,tf,candle_ts,generated_at,payload FROM v10_latest_snapshot;
DROP TABLE v10_latest_snapshot;
ALTER TABLE v10_latest_snapshot_bulk10c2 RENAME TO v10_latest_snapshot;
