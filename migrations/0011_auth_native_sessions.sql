CREATE TABLE `auth_native_session_families` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`client_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_native_families_window" CHECK("auth_native_session_families"."expires_at" > "auth_native_session_families"."created_at" AND "auth_native_session_families"."expires_at" <= "auth_native_session_families"."created_at" + 2592000000),
	CONSTRAINT "auth_native_families_revocation" CHECK("auth_native_session_families"."revoked_at" IS NULL OR "auth_native_session_families"."revoked_at" >= "auth_native_session_families"."created_at")
);
--> statement-breakpoint
CREATE INDEX `auth_native_families_user_idx` ON `auth_native_session_families` (`user_id`);--> statement-breakpoint
CREATE INDEX `auth_native_families_expiry_idx` ON `auth_native_session_families` (`expires_at`);--> statement-breakpoint
CREATE TABLE `auth_native_session_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`family_id` text NOT NULL,
	`access_hash` text NOT NULL,
	`refresh_hash` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`access_expires_at` integer NOT NULL,
	`refresh_used_at` integer,
	`rotation_id` text,
	FOREIGN KEY (`family_id`) REFERENCES `auth_native_session_families`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "auth_native_token_digest" CHECK(length("auth_native_session_tokens"."access_hash") = 64 AND "auth_native_session_tokens"."access_hash" NOT GLOB '*[^0-9a-f]*' AND length("auth_native_session_tokens"."refresh_hash") = 64 AND "auth_native_session_tokens"."refresh_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "auth_native_token_access_window" CHECK("auth_native_session_tokens"."access_expires_at" > "auth_native_session_tokens"."created_at" AND "auth_native_session_tokens"."access_expires_at" <= "auth_native_session_tokens"."created_at" + 900000),
	CONSTRAINT "auth_native_token_rotated" CHECK(("auth_native_session_tokens"."refresh_used_at" IS NULL AND "auth_native_session_tokens"."rotation_id" IS NULL) OR ("auth_native_session_tokens"."refresh_used_at" IS NOT NULL AND "auth_native_session_tokens"."rotation_id" IS NOT NULL AND "auth_native_session_tokens"."refresh_used_at" >= "auth_native_session_tokens"."created_at"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_native_session_tokens_access_hash_unique` ON `auth_native_session_tokens` (`access_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `auth_native_session_tokens_refresh_hash_unique` ON `auth_native_session_tokens` (`refresh_hash`);--> statement-breakpoint
CREATE INDEX `auth_native_tokens_family_idx` ON `auth_native_session_tokens` (`family_id`);--> statement-breakpoint
ALTER TABLE `auth_native_grants` ADD `redemption_id` text;