CREATE TABLE `auth_password_credentials` (
	`user_id` text PRIMARY KEY NOT NULL,
	`password_hash` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_password_credentials_revision" CHECK("auth_password_credentials"."revision" >= 1),
	CONSTRAINT "auth_password_credentials_hash" CHECK(length("auth_password_credentials"."password_hash") = 107 AND substr("auth_password_credentials"."password_hash", 1, 10) = 'scrypt-v1$')
);
--> statement-breakpoint
CREATE TABLE `auth_registration_acceptances` (
	`user_id` text PRIMARY KEY NOT NULL,
	`terms_version` text NOT NULL,
	`privacy_version` text NOT NULL,
	`age_attested` integer NOT NULL,
	`accepted_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_registration_acceptances_age" CHECK("auth_registration_acceptances"."age_attested" = 1),
	CONSTRAINT "auth_registration_acceptances_versions" CHECK(length("auth_registration_acceptances"."terms_version") BETWEEN 1 AND 64 AND length("auth_registration_acceptances"."privacy_version") BETWEEN 1 AND 64)
);
--> statement-breakpoint
ALTER TABLE `auth_action_tokens` ADD `redemption_id` text;