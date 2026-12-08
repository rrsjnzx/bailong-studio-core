CREATE TABLE world_provenance_parts (
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  content_revision TEXT NOT NULL,
  part INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY(user_id,project_id,content_revision,part)
);
--> statement-breakpoint
CREATE VIEW world_document_parts AS
SELECT user_id,project_id,content_revision,part,body,0 AS provenance FROM world_project_parts
UNION ALL
SELECT user_id,project_id,content_revision,part,body,1 AS provenance FROM world_provenance_parts;
--> statement-breakpoint
CREATE TRIGGER world_provenance_inherit AFTER UPDATE OF content_revision ON world_projects
WHEN NEW.content_revision<>OLD.content_revision
 AND NOT EXISTS (SELECT 1 FROM world_project_parts WHERE user_id=NEW.user_id AND project_id=NEW.id AND content_revision=NEW.content_revision)
BEGIN
  INSERT OR IGNORE INTO world_provenance_parts(user_id,project_id,content_revision,part,body)
  SELECT user_id,project_id,NEW.content_revision,part,body FROM world_provenance_parts
   WHERE user_id=OLD.user_id AND project_id=OLD.id AND content_revision=OLD.content_revision;
END;
--> statement-breakpoint
CREATE TRIGGER world_provenance_collect AFTER DELETE ON world_project_parts WHEN OLD.part=0
BEGIN
  DELETE FROM world_provenance_parts WHERE user_id=OLD.user_id AND project_id=OLD.project_id AND content_revision=OLD.content_revision;
END;
--> statement-breakpoint
CREATE TABLE world_restore_saves (
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revision TEXT NOT NULL,
  content_revision TEXT NOT NULL,
  PRIMARY KEY(user_id,project_id)
);
--> statement-breakpoint
CREATE VIEW world_all_versions AS
SELECT *,0 AS recovery FROM world_project_versions
UNION ALL SELECT *,1 AS recovery FROM world_restore_saves;
--> statement-breakpoint
CREATE TRIGGER world_rescue_pin BEFORE DELETE ON world_project_parts
WHEN EXISTS (SELECT 1 FROM world_restore_saves s WHERE s.user_id=OLD.user_id AND s.project_id=OLD.project_id AND s.content_revision=OLD.content_revision)
BEGIN
  SELECT RAISE(IGNORE);
END;
--> statement-breakpoint
CREATE TRIGGER world_promote_rescue AFTER DELETE ON world_project_versions
WHEN EXISTS (SELECT 1 FROM world_restore_saves s WHERE s.user_id=OLD.user_id AND s.project_id=OLD.project_id)
BEGIN
  INSERT INTO world_project_versions(user_id,project_id,id,title,created_at,revision,content_revision)
  SELECT user_id,project_id,id,title,created_at,revision,content_revision FROM world_restore_saves
   WHERE user_id=OLD.user_id AND project_id=OLD.project_id;
  DELETE FROM world_restore_saves WHERE user_id=OLD.user_id AND project_id=OLD.project_id;
END;
