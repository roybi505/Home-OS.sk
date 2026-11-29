CREATE TABLE telegram_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  checked_at INTEGER NOT NULL,
  status TEXT NOT NULL
);
