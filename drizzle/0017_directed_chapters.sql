CREATE TABLE directed_chapters (
  user_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  config TEXT NOT NULL,
  step TEXT NOT NULL DEFAULT 'world',
  attempts INTEGER NOT NULL DEFAULT 0,
  failure TEXT,
  result TEXT,
  PRIMARY KEY(user_id,task_id)
);
