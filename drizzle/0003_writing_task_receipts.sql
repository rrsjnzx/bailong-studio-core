CREATE TABLE writing_task_receipt_parts (
  user_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  start_at INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (user_id,task_id,start_at)
);
