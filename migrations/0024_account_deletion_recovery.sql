CREATE TABLE `account_deletion_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`recovery_hash` text NOT NULL,
	`requested_at` integer NOT NULL,
	`recover_until` integer NOT NULL,
	`cancelled_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "account_deletion_window" CHECK("account_deletion_requests"."recover_until" = "account_deletion_requests"."requested_at" + 2592000000),
	CONSTRAINT "account_deletion_cancel_time" CHECK("account_deletion_requests"."cancelled_at" IS NULL OR ("account_deletion_requests"."cancelled_at" >= "account_deletion_requests"."requested_at" AND "account_deletion_requests"."cancelled_at" < "account_deletion_requests"."recover_until")),
	CONSTRAINT "account_deletion_recovery_digest" CHECK(length("account_deletion_requests"."recovery_hash")=64 AND "account_deletion_requests"."recovery_hash" NOT GLOB '*[^0-9a-f]*')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_deletion_pending_user_idx` ON `account_deletion_requests` (`user_id`) WHERE "account_deletion_requests"."cancelled_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `account_deletion_recovery_hash_idx` ON `account_deletion_requests` (`recovery_hash`);
--> statement-breakpoint
CREATE TRIGGER account_deletion_revoke_sessions
AFTER INSERT ON account_deletion_requests
WHEN NEW.cancelled_at IS NULL
BEGIN
  UPDATE auth_web_sessions SET revoked_at = max(created_at, NEW.requested_at)
   WHERE user_id = NEW.user_id AND revoked_at IS NULL;
  UPDATE auth_native_session_families SET revoked_at = max(created_at, NEW.requested_at)
   WHERE user_id = NEW.user_id AND revoked_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER account_deletion_block_new_web_session
BEFORE INSERT ON auth_web_sessions
WHEN EXISTS (SELECT 1 FROM account_deletion_requests d WHERE d.user_id=NEW.user_id AND d.cancelled_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'account temporarily unavailable');
END;
--> statement-breakpoint
CREATE TRIGGER account_deletion_block_new_native_session
BEFORE INSERT ON auth_native_session_families
WHEN EXISTS (SELECT 1 FROM account_deletion_requests d WHERE d.user_id=NEW.user_id AND d.cancelled_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'account temporarily unavailable');
END;
