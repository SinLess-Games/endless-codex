ALTER TABLE `account_profile_settings` ADD `username` text;--> statement-breakpoint
CREATE UNIQUE INDEX `account_profile_username_unique` ON `account_profile_settings` (lower("username"));