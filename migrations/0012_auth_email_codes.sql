CREATE TABLE `auth_email_codes` (
	`challenge_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`issued_to` text NOT NULL,
	`code_mac` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`expires_at` integer NOT NULL,
	`consumed_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_email_codes_digests" CHECK(length("auth_email_codes"."challenge_hash") = 64 AND "auth_email_codes"."challenge_hash" NOT GLOB '*[^0-9a-f]*' AND length("auth_email_codes"."code_mac") = 64 AND "auth_email_codes"."code_mac" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "auth_email_codes_attempt_budget" CHECK("auth_email_codes"."attempts" BETWEEN 0 AND 5),
	CONSTRAINT "auth_email_codes_window" CHECK("auth_email_codes"."expires_at" > "auth_email_codes"."created_at" AND "auth_email_codes"."expires_at" <= "auth_email_codes"."created_at" + 600000),
	CONSTRAINT "auth_email_codes_consumption" CHECK("auth_email_codes"."consumed_at" IS NULL OR ("auth_email_codes"."attempts" > 0 AND "auth_email_codes"."consumed_at" >= "auth_email_codes"."created_at" AND "auth_email_codes"."consumed_at" < "auth_email_codes"."expires_at"))
);
--> statement-breakpoint
CREATE INDEX `auth_email_codes_user_idx` ON `auth_email_codes` (`user_id`);--> statement-breakpoint
CREATE INDEX `auth_email_codes_expiry_idx` ON `auth_email_codes` (`expires_at`);