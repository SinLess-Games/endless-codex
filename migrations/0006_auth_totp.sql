CREATE TABLE `auth_totp_factors` (
	`user_id` text PRIMARY KEY NOT NULL,
	`factor_id` text NOT NULL,
	`sealed_seed` text NOT NULL,
	`key_version` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`enrollment_expires_at` integer NOT NULL,
	`confirmed_at` integer,
	`last_accepted_step` integer,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_totp_key_version" CHECK("auth_totp_factors"."key_version" >= 1),
	CONSTRAINT "auth_totp_envelope" CHECK(length("auth_totp_factors"."sealed_seed") = 96 AND "auth_totp_factors"."sealed_seed" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "auth_totp_enrollment_window" CHECK("auth_totp_factors"."enrollment_expires_at" > "auth_totp_factors"."created_at" AND "auth_totp_factors"."enrollment_expires_at" <= "auth_totp_factors"."created_at" + 600000),
	CONSTRAINT "auth_totp_confirmed_step" CHECK(("auth_totp_factors"."confirmed_at" IS NULL AND "auth_totp_factors"."last_accepted_step" IS NULL) OR ("auth_totp_factors"."confirmed_at" IS NOT NULL AND "auth_totp_factors"."last_accepted_step" IS NOT NULL AND "auth_totp_factors"."confirmed_at" >= "auth_totp_factors"."created_at" AND "auth_totp_factors"."confirmed_at" < "auth_totp_factors"."enrollment_expires_at" AND "auth_totp_factors"."last_accepted_step" >= 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_totp_factors_factor_id_unique` ON `auth_totp_factors` (`factor_id`);