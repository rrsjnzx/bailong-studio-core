CREATE TABLE `writing_library` (
  `user_id` text PRIMARY KEY NOT NULL,
  `revision` text NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `writing_library_parts` (
  `user_id` text NOT NULL,
  `part` integer NOT NULL,
  `body` text NOT NULL,
  PRIMARY KEY (`user_id`, `part`),
  FOREIGN KEY (`user_id`) REFERENCES `writing_library` (`user_id`) ON DELETE CASCADE
);
