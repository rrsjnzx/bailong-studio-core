CREATE TABLE world_design_jobs (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  specialty TEXT NOT NULL,
  title TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  selected_ids TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  grant_secret TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  page_count INTEGER NOT NULL,
  submission_hash TEXT,
  proposal_id TEXT,
  PRIMARY KEY(user_id,id)
);
--> statement-breakpoint
CREATE INDEX world_design_by_project ON world_design_jobs(user_id,project_id,created_at,id);
--> statement-breakpoint
CREATE TABLE world_design_pages (
  user_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  page INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY(user_id,job_id,page),
  FOREIGN KEY(user_id,job_id) REFERENCES world_design_jobs(user_id,id) ON DELETE CASCADE
);
