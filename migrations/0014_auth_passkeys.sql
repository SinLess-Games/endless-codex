CREATE TABLE `auth_passkey_challenges` (
	`hash` text PRIMARY KEY NOT NULL,
	`browser_hash` text NOT NULL,
	`purpose` text NOT NULL,
	`origin` text NOT NULL,
	`rp_id` text NOT NULL,
	`user_id` text,
	`session_id` text,
	`password_revision` integer,
	`credential_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`expires_at` integer NOT NULL,
	`claim_id` text,
	CONSTRAINT "auth_passkey_challenge_purpose" CHECK("auth_passkey_challenges"."purpose" IN ('register','activate','authenticate')),
	CONSTRAINT "auth_passkey_challenge_digest" CHECK(length("auth_passkey_challenges"."hash") = 64 AND length("auth_passkey_challenges"."browser_hash") = 64),
	CONSTRAINT "auth_passkey_challenge_expiry" CHECK("auth_passkey_challenges"."expires_at" > "auth_passkey_challenges"."created_at" AND "auth_passkey_challenges"."expires_at" <= "auth_passkey_challenges"."created_at" + 120000)
);
--> statement-breakpoint
CREATE INDEX `auth_passkey_challenges_expiry_idx` ON `auth_passkey_challenges` (`expires_at`);--> statement-breakpoint
CREATE TABLE `auth_passkey_handles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`handle` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_passkey_handles_handle_unique` ON `auth_passkey_handles` (`handle`);--> statement-breakpoint
CREATE TABLE `auth_passkeys` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`public_key` text NOT NULL,
	`rp_id` text NOT NULL,
	`counter` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`confirmed_at` integer,
	`enrollment_session_id` text,
	`enrollment_password_revision` integer,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `auth_passkey_handles`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_passkey_counter" CHECK("auth_passkeys"."counter" BETWEEN 0 AND 4294967295),
	CONSTRAINT "auth_passkey_material" CHECK(length("auth_passkeys"."id") BETWEEN 1 AND 1400 AND length("auth_passkeys"."public_key") BETWEEN 1 AND 512),
	CONSTRAINT "auth_passkey_enrollment" CHECK(("auth_passkeys"."confirmed_at" IS NULL AND "auth_passkeys"."enrollment_session_id" IS NOT NULL AND "auth_passkeys"."enrollment_password_revision" IS NOT NULL) OR ("auth_passkeys"."confirmed_at" IS NOT NULL AND "auth_passkeys"."enrollment_session_id" IS NULL AND "auth_passkeys"."enrollment_password_revision" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `auth_passkeys_account_idx` ON `auth_passkeys` (`user_id`,`rp_id`);