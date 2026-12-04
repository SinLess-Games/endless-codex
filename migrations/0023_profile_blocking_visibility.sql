CREATE TABLE `profile_blocks` (
	`blocker_id` text NOT NULL,
	`blocked_id` text NOT NULL,
	`block_id` text NOT NULL,
	`saved_username` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`blocker_id`, `blocked_id`),
	FOREIGN KEY (`blocker_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`blocked_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "profile_blocks_no_self" CHECK("profile_blocks"."blocker_id" <> "profile_blocks"."blocked_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_blocks_id_idx` ON `profile_blocks` (`block_id`);--> statement-breakpoint
CREATE INDEX `profile_blocks_target_idx` ON `profile_blocks` (`blocked_id`);--> statement-breakpoint
ALTER TABLE `account_profile_settings` ADD `public_profile` integer DEFAULT false;