-- Versioned additive migration for DELTA MONITOR BULK-03-FIXED
CREATE TABLE IF NOT EXISTS bulk03_execution_leases (
  lease_key TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'ASSTRADES' CHECK (account_id = 'ASSTRADES'),
  execution_mode TEXT NOT NULL DEFAULT 'STOP_ALL' CHECK (execution_mode IN ('CLOUD_ACTIVE', 'GITHUB_ACTIVE', 'STOP_ALL')),
  holder TEXT,
  lease_expires_at INTEGER,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bulk03_delivery_outbox (
  event_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'ASSTRADES' CHECK (account_id = 'ASSTRADES'),
  market TEXT NOT NULL,
  strategy_id TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  event_type TEXT NOT NULL,
  candle_ts INTEGER NOT NULL,
  delivery_state TEXT NOT NULL DEFAULT 'PENDING' CHECK (delivery_state IN ('PENDING', 'SENDING', 'SENT', 'FAILED', 'UNCERTAIN')),
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bulk03_strategy_settings (
  strategy_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT 'ASSTRADES' CHECK (account_id = 'ASSTRADES'),
  strategy_name TEXT NOT NULL,
  backtest_enabled INTEGER NOT NULL DEFAULT 1,
  live_enabled INTEGER NOT NULL DEFAULT 0 CHECK (live_enabled = 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bulk03_backtest_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL DEFAULT 'ASSTRADES' CHECK (account_id = 'ASSTRADES'),
  strategy_id TEXT NOT NULL,
  market TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('D', 'W', 'M', 'Y')),
  capital_inr REAL NOT NULL DEFAULT 10000,
  risk_pct REAL NOT NULL DEFAULT 5,
  net_rr INTEGER NOT NULL CHECK (net_rr IN (3, 5)),
  compounding INTEGER NOT NULL DEFAULT 0,
  net_pnl_inr REAL NOT NULL,
  max_drawdown_inr REAL NOT NULL,
  final_equity_inr REAL NOT NULL,
  created_at TEXT NOT NULL
);
