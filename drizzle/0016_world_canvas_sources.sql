CREATE TABLE world_canvas_sources (
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  content_revision TEXT NOT NULL,
  bindings TEXT NOT NULL,
  PRIMARY KEY(user_id,project_id,content_revision)
);
--> statement-breakpoint
CREATE TRIGGER world_canvas_sources_inherit AFTER UPDATE OF content_revision ON world_projects
WHEN NEW.content_revision <> OLD.content_revision
 AND NOT EXISTS (SELECT 1 FROM world_project_parts WHERE user_id=NEW.user_id AND project_id=NEW.id AND content_revision=NEW.content_revision)
BEGIN
  INSERT OR IGNORE INTO world_canvas_sources(user_id,project_id,content_revision,bindings)
  SELECT user_id,project_id,NEW.content_revision,bindings FROM world_canvas_sources
   WHERE user_id=OLD.user_id AND project_id=OLD.id AND content_revision=OLD.content_revision;
END;
--> statement-breakpoint
CREATE TRIGGER world_canvas_sources_collect AFTER DELETE ON world_project_parts WHEN OLD.part=0
BEGIN
  DELETE FROM world_canvas_sources WHERE user_id=OLD.user_id AND project_id=OLD.project_id AND content_revision=OLD.content_revision;
END;
