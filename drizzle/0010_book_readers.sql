CREATE TABLE book_readers (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, book TEXT NOT NULL, label TEXT NOT NULL,
  invite_hash TEXT UNIQUE, expires INTEGER NOT NULL, reader TEXT, revoked_at INTEGER, created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX book_readers_owner ON book_readers(owner,created_at);
--> statement-breakpoint
CREATE INDEX book_readers_recipient ON book_readers(reader,revoked_at);
