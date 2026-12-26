CREATE TABLE `auth_totp_challenges` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`browser_hash` text NOT NULL,
	`user_id` text NOT NULL,
	`factor_id` text NOT NULL,
	`credential_revision` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`expires_at` integer NOT NULL,
	`consumed_at` integer,
	`claim_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_totp_challenge_digest" CHECK(length("auth_totp_challenges"."token_hash") = 64 AND "auth_totp_challenges"."token_hash" NOT GLOB '*[^0-9a-f]*' AND length("auth_totp_challenges"."browser_hash") = 64 AND "auth_totp_challenges"."browser_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "auth_totp_challenge_revision" CHECK("auth_totp_challenges"."credential_revision" >= 1),
	CONSTRAINT "auth_totp_challenge_window" CHECK("auth_totp_challenges"."expires_at" > "auth_totp_challenges"."created_at" AND "auth_totp_challenges"."expires_at" <= "auth_totp_challenges"."created_at" + 300000),
	CONSTRAINT "auth_totp_challenge_claim" CHECK(("auth_totp_challenges"."consumed_at" IS NULL AND "auth_totp_challenges"."claim_id" IS NULL) OR ("auth_totp_challenges"."consumed_at" IS NOT NULL AND "auth_totp_challenges"."claim_id" IS NOT NULL AND "auth_totp_challenges"."consumed_at" >= "auth_totp_challenges"."created_at" AND "auth_totp_challenges"."consumed_at" < "auth_totp_challenges"."expires_at"))
);
--> statement-breakpoint
CREATE INDEX `auth_totp_challenge_expiry_idx` ON `auth_totp_challenges` (`expires_at`);