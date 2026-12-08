CREATE TABLE executor_hosts (
  user_id TEXT NOT NULL, id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL, transport TEXT NOT NULL, created_at INTEGER NOT NULL,
  seen_at INTEGER, revoked_at INTEGER, valid_until INTEGER NOT NULL, unavailable_until INTEGER, last_error TEXT,
  PRIMARY KEY(user_id,id)
);
--> statement-breakpoint
CREATE TABLE executor_runs (
  user_id TEXT NOT NULL, task_id TEXT NOT NULL, stage INTEGER NOT NULL DEFAULT 0,
  phase TEXT NOT NULL DEFAULT 'ready', lease TEXT, host_id TEXT, lease_until INTEGER,
  model TEXT, workflow TEXT NOT NULL DEFAULT 'subscription-team-v3', changed_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,task_id)
);
--> statement-breakpoint
CREATE TABLE executor_checkpoints (
  user_id TEXT NOT NULL, task_id TEXT NOT NULL, stage INTEGER NOT NULL,
  lease TEXT NOT NULL, host_id TEXT NOT NULL, model TEXT NOT NULL,
  output TEXT NOT NULL, output_hash TEXT NOT NULL, output_count INTEGER NOT NULL, accepted_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,task_id,stage)
);
--> statement-breakpoint
CREATE INDEX executor_pending ON executor_runs(user_id,phase,stage,changed_at);
--> statement-breakpoint
CREATE TABLE executor_enrollments (
  code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, label TEXT NOT NULL, expires_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE writing_modes ADD COLUMN length_min INTEGER;
--> statement-breakpoint
ALTER TABLE writing_modes ADD COLUMN length_max INTEGER;
--> statement-breakpoint
ALTER TABLE writing_tasks ADD COLUMN reviewed_length INTEGER;
