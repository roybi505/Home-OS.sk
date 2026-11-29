CREATE TABLE lists(id TEXT PRIMARY KEY, name TEXT NOT NULL, owner TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{"items":[],"aliases":{},"categories":[]}');
CREATE TABLE members(uid TEXT NOT NULL, list_id TEXT NOT NULL REFERENCES lists(id), PRIMARY KEY(uid,list_id));
CREATE TABLE users(uid TEXT PRIMARY KEY, active TEXT NOT NULL REFERENCES lists(id));
CREATE TABLE changes(list_id TEXT NOT NULL REFERENCES lists(id), rev INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, previous TEXT NOT NULL, purchases TEXT NOT NULL, at INTEGER NOT NULL DEFAULT(unixepoch()), PRIMARY KEY(list_id,rev));
CREATE TABLE receipts(id TEXT PRIMARY KEY, reply TEXT NOT NULL, delivered INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE INDEX receipts_age ON receipts(at);
CREATE TABLE invites(token TEXT PRIMARY KEY, list_id TEXT NOT NULL REFERENCES lists(id), expires INTEGER NOT NULL);
CREATE TABLE pending(uid TEXT PRIMARY KEY, list_id TEXT NOT NULL, rev INTEGER NOT NULL, command TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TRIGGER valid_change BEFORE INSERT ON changes WHEN NOT EXISTS (SELECT 1 FROM lists JOIN members ON list_id=id WHERE id=NEW.list_id AND members.uid=NEW.actor AND lists.rev+1=NEW.rev) BEGIN SELECT RAISE(ABORT,'stale revision'); END;
