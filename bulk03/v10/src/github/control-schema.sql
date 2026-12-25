CREATE TABLE IF NOT EXISTS v10_research_control (
 account TEXT PRIMARY KEY CHECK(account='ASSTRADES'),
 mode TEXT NOT NULL DEFAULT 'STOP' CHECK(mode IN ('STOP','GITHUB_ACTIVE')),
 timeframe TEXT NOT NULL DEFAULT '15m' CHECK(timeframe='15m'),
 expires_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO v10_research_control(account) VALUES ('ASSTRADES');
CREATE TABLE IF NOT EXISTS v10_research_slots (
 account TEXT NOT NULL CHECK(account='ASSTRADES'),
 slot INTEGER NOT NULL CHECK(slot>=0 AND slot%900000=0),
 claimed_at INTEGER NOT NULL,
 PRIMARY KEY(account,slot)
);
