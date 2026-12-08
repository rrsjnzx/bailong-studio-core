CREATE TABLE world_projects (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  revision TEXT NOT NULL,
  content_revision TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,id)
);
--> statement-breakpoint
CREATE TABLE world_project_parts (
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  content_revision TEXT NOT NULL,
  part INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY(user_id,project_id,content_revision,part)
);
--> statement-breakpoint
CREATE TABLE world_project_versions (
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revision TEXT NOT NULL,
  content_revision TEXT NOT NULL,
  PRIMARY KEY(user_id,project_id,id)
);
