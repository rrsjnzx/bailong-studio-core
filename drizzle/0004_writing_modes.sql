CREATE TABLE writing_modes (
  user_id TEXT NOT NULL, task_id TEXT NOT NULL, mode TEXT NOT NULL,
  state TEXT NOT NULL, created_at INTEGER NOT NULL, device_id TEXT, failure TEXT,
  PRIMARY KEY(user_id,task_id)
);
--> statement-breakpoint
CREATE INDEX writing_mode_queue ON writing_modes(user_id,mode,state,created_at);
--> statement-breakpoint
CREATE TABLE writing_mode_devices (
  user_id TEXT NOT NULL, device_id TEXT NOT NULL, last_seen INTEGER NOT NULL,
  PRIMARY KEY(user_id,device_id)
);
