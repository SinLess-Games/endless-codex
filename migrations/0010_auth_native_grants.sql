CREATE TABLE `auth_native_grants` (
	`code_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`web_session_id` text NOT NULL,
	`client_id` text NOT NULL,
	`redirect_uri` text NOT NULL,
	`challenge` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`expires_at` integer NOT NULL,
	`consumed_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_native_grants_code_digest" CHECK(length("auth_native_grants"."code_hash") = 64 AND "auth_native_grants"."code_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "auth_native_grants_binding" CHECK(length("auth_native_grants"."client_id") BETWEEN 1 AND 64 AND length("auth_native_grants"."redirect_uri") BETWEEN 1 AND 512 AND length("auth_native_grants"."challenge") = 43 AND "auth_native_grants"."challenge" NOT GLOB '*[^0-9A-Za-z_-]*'),
	CONSTRAINT "auth_native_grants_lifetime" CHECK("auth_native_grants"."expires_at" > "auth_native_grants"."created_at" AND "auth_native_grants"."expires_at" <= "auth_native_grants"."created_at" + 120000),
	CONSTRAINT "auth_native_grants_consumed_at" CHECK("auth_native_grants"."consumed_at" IS NULL OR ("auth_native_grants"."consumed_at" >= "auth_native_grants"."created_at" AND "auth_native_grants"."consumed_at" < "auth_native_grants"."expires_at"))
);
--> statement-breakpoint
CREATE INDEX `auth_native_grants_expiry_idx` ON `auth_native_grants` (`expires_at`);