-- Existing D1 schema compatibility (delta-monitor-db)
CREATE TABLE IF NOT EXISTS timeframe_settings (
  tf TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS market_settings (
  market TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS market_timeframe_settings (
  market TEXT NOT NULL,
  tf TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (market, tf)
);

CREATE TABLE IF NOT EXISTS signal_state (
  market TEXT NOT NULL,
  tf TEXT NOT NULL,
  last_candle INTEGER,
  last_signal TEXT,
  PRIMARY KEY (market, tf)
);

CREATE TABLE IF NOT EXISTS alert_history (
  event_id TEXT PRIMARY KEY,
  market TEXT NOT NULL,
  tf TEXT NOT NULL,
  candle_time INTEGER NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed', 'uncertain')),
  created_at TEXT NOT NULL,
  sent_at TEXT
);

CREATE TABLE IF NOT EXISTS scanner_status (
  id INTEGER PRIMARY KEY,
  mode TEXT NOT NULL DEFAULT 'STOP_ALL',
  last_run TEXT,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS delivery_settings (
  id INTEGER PRIMARY KEY,
  running INTEGER NOT NULL DEFAULT 0,
  telegram INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS indicator_settings (
  indicator TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1
);
