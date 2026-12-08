CREATE TABLE writing_tasks (
  user_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  book_id TEXT NOT NULL DEFAULT '',
  chapter_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  target TEXT,
  prompt_hash TEXT NOT NULL DEFAULT '',
  prompt_length INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  suggestion TEXT NOT NULL DEFAULT '',
  review TEXT,
  review_version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, task_id)
);
--> statement-breakpoint
CREATE INDEX writing_tasks_chapter ON writing_tasks(user_id, book_id, chapter_id, status);
--> statement-breakpoint
CREATE TABLE writing_task_parts (
  user_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  start_at INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (user_id, task_id, start_at)
);
--> statement-breakpoint
CREATE TABLE writing_task_reads (
  user_id TEXT NOT NULL, task_id TEXT NOT NULL, entry_id TEXT NOT NULL, digest TEXT NOT NULL,
  start_at INTEGER NOT NULL, end_at INTEGER NOT NULL, delivered_until INTEGER NOT NULL,
  PRIMARY KEY(user_id,task_id,entry_id,start_at)
);
