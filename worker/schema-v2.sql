-- Ablestore home-services marketplace (v2). Safe to run more than once.
CREATE TABLE IF NOT EXISTS pros (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  token TEXT NOT NULL UNIQUE,
  name TEXT, biz TEXT, email TEXT, phone TEXT,
  trades TEXT NOT NULL,   -- comma list of trade keys, e.g. "plumb,elec"
  cities TEXT NOT NULL,   -- comma list of city keys, e.g. "naz,hfa"
  langs TEXT, lang TEXT, ip_hash TEXT,
  status TEXT NOT NULL DEFAULT 'active'
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  token TEXT NOT NULL UNIQUE,
  name TEXT, email TEXT, phone TEXT,
  cat TEXT NOT NULL, city TEXT NOT NULL, timing TEXT, descr TEXT, lang TEXT, ip_hash TEXT,
  status TEXT NOT NULL DEFAULT 'open',  -- open | hired | closed
  hired_quote INTEGER
);
CREATE INDEX IF NOT EXISTS jobs_match ON jobs (status, cat, city, created_at);
CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  job_id INTEGER NOT NULL, pro_id INTEGER NOT NULL,
  price INTEGER NOT NULL, avail TEXT, note TEXT,
  UNIQUE (job_id, pro_id)
);
CREATE INDEX IF NOT EXISTS quotes_job ON quotes (job_id);
