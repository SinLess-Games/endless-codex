CREATE TABLE `account_profile_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`profile` text DEFAULT '{}' NOT NULL,
	`visibility` text DEFAULT '{}' NOT NULL,
	`preferences` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
