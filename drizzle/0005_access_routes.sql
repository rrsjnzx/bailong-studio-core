ALTER TABLE writing_tasks ADD COLUMN requires_selection INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE writing_modes ADD COLUMN access_route TEXT;
--> statement-breakpoint
ALTER TABLE writing_modes ADD COLUMN conversation_notes TEXT;
--> statement-breakpoint
ALTER TABLE writing_modes ADD COLUMN handoff_hash TEXT;
--> statement-breakpoint
ALTER TABLE writing_modes ADD COLUMN inbox_open INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE writing_modes ADD COLUMN writer_hash TEXT;
--> statement-breakpoint
ALTER TABLE writing_modes ADD COLUMN clean_read_until INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE writing_modes ADD COLUMN clean_read_complete INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE writing_access_preferences (user_id TEXT NOT NULL PRIMARY KEY, access_route TEXT NOT NULL, mode TEXT NOT NULL);
--> statement-breakpoint
ALTER TABLE writing_mode_devices ADD COLUMN team_last_seen INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE chapter_conversation_proposals (
  user_id TEXT NOT NULL, book_id TEXT NOT NULL, chapter_id TEXT NOT NULL,
  id TEXT NOT NULL, notes TEXT NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,book_id,chapter_id)
);
