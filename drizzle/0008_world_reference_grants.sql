CREATE TABLE world_reference_requests (
  code_hash TEXT PRIMARY KEY, recipient TEXT NOT NULL, expires_at INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX world_reference_request_recipient ON world_reference_requests(recipient,expires_at);
--> statement-breakpoint
CREATE TABLE world_reference_grants (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, recipient TEXT NOT NULL, project_id TEXT NOT NULL,
  version_id TEXT NOT NULL, title TEXT NOT NULL, created_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX world_reference_grantee ON world_reference_grants(recipient,revoked);
--> statement-breakpoint
CREATE INDEX world_reference_grantor ON world_reference_grants(owner,project_id,revoked);
