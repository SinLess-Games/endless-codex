CREATE TABLE `auth_admission_buckets` (
	`scope_hash` text PRIMARY KEY NOT NULL,
	`window_started_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`expires_at` integer NOT NULL,
	`hits` integer NOT NULL,
	CONSTRAINT "auth_admission_scope_digest" CHECK(length("auth_admission_buckets"."scope_hash") = 64 AND "auth_admission_buckets"."scope_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "auth_admission_window" CHECK("auth_admission_buckets"."expires_at" > "auth_admission_buckets"."window_started_at" AND "auth_admission_buckets"."expires_at" <= "auth_admission_buckets"."window_started_at" + 1800000),
	CONSTRAINT "auth_admission_hits" CHECK("auth_admission_buckets"."hits" BETWEEN 1 AND 6)
);
--> statement-breakpoint
CREATE INDEX `auth_admission_expiry_idx` ON `auth_admission_buckets` (`expires_at`);