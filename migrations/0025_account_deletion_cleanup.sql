CREATE TABLE `account_deletion_media_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_digest` text NOT NULL,
	`export_digest` text NOT NULL,
	`created_at` integer NOT NULL
);
