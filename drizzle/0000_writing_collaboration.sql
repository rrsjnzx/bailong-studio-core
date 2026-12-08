CREATE TABLE `writing_collaboration` (
  `user_id` text PRIMARY KEY NOT NULL,
  `task_id` text NOT NULL,
  `title` text NOT NULL,
  `prompt` text NOT NULL,
  `suggestion` text DEFAULT '' NOT NULL,
  `expires_at` integer NOT NULL
);
