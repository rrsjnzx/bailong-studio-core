CREATE TABLE canvas_link_compat_parts (
  user_id TEXT NOT NULL,
  part INTEGER NOT NULL,
  revision TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (user_id, part)
);
