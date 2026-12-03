CREATE TABLE `auth_recovery_codes` (
	`code_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`factor_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`consumed_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_recovery_code_digest" CHECK(length("auth_recovery_codes"."code_hash") = 64 AND "auth_recovery_codes"."code_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "auth_recovery_code_consumed_at" CHECK("auth_recovery_codes"."consumed_at" IS NULL OR "auth_recovery_codes"."consumed_at" >= "auth_recovery_codes"."created_at")
);
--> statement-breakpoint
CREATE INDEX `auth_recovery_codes_account_idx` ON `auth_recovery_codes` (`user_id`,`factor_id`);--> statement-breakpoint
ALTER TABLE `auth_web_sessions` ADD `totp_factor_id` text;