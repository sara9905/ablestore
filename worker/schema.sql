CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  name TEXT, email TEXT, url TEXT, plan TEXT, msg TEXT, scan TEXT, source TEXT, country TEXT,
  ip_hash TEXT,
  status TEXT NOT NULL DEFAULT 'new',     -- new | replied | quoted | won | lost
  quote_usd INTEGER, notes TEXT
);
CREATE INDEX IF NOT EXISTS leads_ip_time ON leads (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS leads_status ON leads (status);

CREATE TABLE IF NOT EXISTS events (
  day TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, name)
);
