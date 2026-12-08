ALTER TABLE world_design_jobs ADD COLUMN access_route TEXT NOT NULL DEFAULT 'codex_web';
--> statement-breakpoint
ALTER TABLE world_design_jobs ADD COLUMN mode TEXT NOT NULL DEFAULT 'independent';
--> statement-breakpoint
ALTER TABLE world_design_jobs ADD COLUMN workflow TEXT NOT NULL DEFAULT 'single';
--> statement-breakpoint
ALTER TABLE world_design_jobs ADD COLUMN device_id TEXT;
--> statement-breakpoint
ALTER TABLE world_design_jobs ADD COLUMN run_phase TEXT NOT NULL DEFAULT 'ready';
--> statement-breakpoint
ALTER TABLE world_design_jobs ADD COLUMN lease TEXT;
--> statement-breakpoint
ALTER TABLE world_design_jobs ADD COLUMN lease_until INTEGER;
--> statement-breakpoint
ALTER TABLE world_design_jobs ADD COLUMN run_error TEXT;
--> statement-breakpoint
ALTER TABLE world_design_jobs ADD COLUMN run_receipt TEXT;
--> statement-breakpoint
CREATE INDEX world_design_device_queue ON world_design_jobs(user_id,device_id,run_phase,created_at);
