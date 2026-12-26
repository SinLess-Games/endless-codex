CREATE TABLE `auth_action_tokens` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`purpose` text NOT NULL,
	`issued_to` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`consumed_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_action_tokens_purpose" CHECK("auth_action_tokens"."purpose" IN ('verify_email', 'reset_password', 'magic_sign_in')),
	CONSTRAINT "auth_action_tokens_digest" CHECK(length("auth_action_tokens"."token_hash") = 64 AND "auth_action_tokens"."token_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "auth_action_tokens_lifetime" CHECK("auth_action_tokens"."expires_at" > "auth_action_tokens"."created_at" AND "auth_action_tokens"."expires_at" <= "auth_action_tokens"."created_at" + 900000),
	CONSTRAINT "auth_action_tokens_consumed_at" CHECK("auth_action_tokens"."consumed_at" IS NULL OR ("auth_action_tokens"."consumed_at" >= "auth_action_tokens"."created_at" AND "auth_action_tokens"."consumed_at" < "auth_action_tokens"."expires_at"))
);
--> statement-breakpoint
CREATE INDEX `auth_action_tokens_user_purpose_idx` ON `auth_action_tokens` (`user_id`,`purpose`);--> statement-breakpoint
CREATE INDEX `auth_action_tokens_expiry_idx` ON `auth_action_tokens` (`expires_at`);