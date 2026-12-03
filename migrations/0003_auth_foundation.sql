CREATE TABLE `auth_identities` (
	`user_id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`email_verified_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_identities_email_canonical" CHECK(length("auth_identities"."email") BETWEEN 3 AND 254 AND "auth_identities"."email" = lower(trim("auth_identities"."email")) AND instr("auth_identities"."email", '@') > 1),
	CONSTRAINT "auth_identities_verified_at_positive" CHECK("auth_identities"."email_verified_at" IS NULL OR "auth_identities"."email_verified_at" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_identities_email_unique` ON `auth_identities` (`email`);--> statement-breakpoint
CREATE TABLE `auth_provider_accounts` (
	`provider` text NOT NULL,
	`provider_account_id` text NOT NULL,
	`user_id` text NOT NULL,
	`linked_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`provider`, `provider_account_id`),
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_provider_accounts_provider" CHECK("auth_provider_accounts"."provider" IN ('discord', 'github', 'google')),
	CONSTRAINT "auth_provider_accounts_external_id" CHECK(length(trim("auth_provider_accounts"."provider_account_id")) BETWEEN 1 AND 255)
);
--> statement-breakpoint
CREATE INDEX `auth_provider_accounts_user_idx` ON `auth_provider_accounts` (`user_id`);--> statement-breakpoint
CREATE TABLE `auth_web_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_web_sessions_digest_format" CHECK(length("auth_web_sessions"."token_hash") = 64 AND "auth_web_sessions"."token_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "auth_web_sessions_expiry" CHECK("auth_web_sessions"."expires_at" > "auth_web_sessions"."created_at"),
	CONSTRAINT "auth_web_sessions_revoked_at" CHECK("auth_web_sessions"."revoked_at" IS NULL OR "auth_web_sessions"."revoked_at" >= "auth_web_sessions"."created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_web_sessions_token_hash_unique` ON `auth_web_sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `auth_web_sessions_user_idx` ON `auth_web_sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `auth_web_sessions_expiry_idx` ON `auth_web_sessions` (`expires_at`);