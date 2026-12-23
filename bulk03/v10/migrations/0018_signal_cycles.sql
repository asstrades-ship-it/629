CREATE TABLE IF NOT EXISTS v18_signal_cycles (
 account TEXT NOT NULL CHECK(account='ASSTRADES'),
 cycle_id TEXT PRIMARY KEY,
 market TEXT NOT NULL,
 tf TEXT NOT NULL,
 side TEXT NOT NULL CHECK(side IN ('BUY','SELL')),
 entry_type TEXT NOT NULL,
 entry_price REAL NOT NULL CHECK(entry_price>0),
 stop_price REAL NOT NULL CHECK(stop_price>0),
 target_price REAL NOT NULL CHECK(target_price>0),
 entry_at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('ACTIVE','CLOSED')),
 management_state TEXT NOT NULL DEFAULT 'NORMAL',
 last_event_at INTEGER NOT NULL,
 exit_type TEXT CHECK(exit_type IN ('SL','TARGET','EXIT')),
 exit_price REAL,
 exit_at INTEGER,
 updated_at INTEGER NOT NULL,
 CHECK(
  (state='ACTIVE' AND exit_type IS NULL
   AND exit_price IS NULL AND exit_at IS NULL)
  OR
  (state='CLOSED' AND exit_type IS NOT NULL
   AND exit_price IS NOT NULL AND exit_at>=entry_at)
 )
);

CREATE UNIQUE INDEX IF NOT EXISTS v18_one_active_cycle
 ON v18_signal_cycles(account,market)
 WHERE state='ACTIVE';

CREATE INDEX IF NOT EXISTS v18_cycle_history
 ON v18_signal_cycles(account,market,tf,entry_at DESC);

CREATE TABLE IF NOT EXISTS v18_signal_cycle_events (
 event_id TEXT PRIMARY KEY,
 cycle_id TEXT NOT NULL,
 event_type TEXT NOT NULL,
 candle_at INTEGER NOT NULL,
 detected_at INTEGER NOT NULL,
 price REAL,
 details TEXT NOT NULL DEFAULT '{}',
 FOREIGN KEY(cycle_id)
 REFERENCES v18_signal_cycles(cycle_id)
);

CREATE INDEX IF NOT EXISTS v18_cycle_event_history
 ON v18_signal_cycle_events(cycle_id,candle_at,event_id);
