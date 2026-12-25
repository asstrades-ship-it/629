CREATE TABLE IF NOT EXISTS bulk03_control (id INTEGER PRIMARY KEY CHECK(id=1), settings_json TEXT NOT NULL, holder TEXT);
CREATE TABLE IF NOT EXISTS bulk03_research_alerts (event_id TEXT PRIMARY KEY, market TEXT NOT NULL, tf TEXT NOT NULL, candle_time INTEGER NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL);
