ALTER TABLE world_projects ADD COLUMN extraction_book TEXT;
--> statement-breakpoint
CREATE INDEX world_projects_extraction_book ON world_projects(user_id,extraction_book);
--> statement-breakpoint
UPDATE world_projects AS w SET extraction_book=(
  SELECT CASE WHEN marker>0 AND json_valid('{'||substr(tail,marker))
    THEN json_extract('{'||substr(tail,marker),'$.sourceArchive.bookId') END
  FROM (SELECT tail,instr(tail,'"sourceArchive":{"bookId":') AS marker FROM (
    SELECT group_concat(body,'') AS tail FROM (
    SELECT body FROM world_project_parts p WHERE p.user_id=w.user_id AND p.project_id=w.id
      AND p.content_revision=w.content_revision AND p.part>=(
        SELECT MAX(q.part)-1 FROM world_project_parts q WHERE q.user_id=w.user_id AND q.project_id=w.id AND q.content_revision=w.content_revision
      ) ORDER BY p.part
  )))
);
