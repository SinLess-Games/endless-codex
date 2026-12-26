CREATE TABLE `auth_security_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`legal_hold` integer DEFAULT false NOT NULL,
	`notice_state` text DEFAULT 'none' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer DEFAULT 0 NOT NULL,
	`lease` text,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "auth_security_events_kind" CHECK("auth_security_events"."kind" IN ('registered','email-verified','password-reset','browser-signin','native-signin','session-revoked','native-revoked','provider-linked','provider-unlinked','mfa-enrolled','passkey-enrolled','passkey-revoked','recovery-codes-changed','signin-failed','locked-out')),
	CONSTRAINT "auth_security_events_notice_state" CHECK("auth_security_events"."notice_state" IN ('none','pending','sending','sent','failed')),
	CONSTRAINT "auth_security_events_attempts" CHECK("auth_security_events"."attempts" BETWEEN 0 AND 5)
);
--> statement-breakpoint
CREATE INDEX `auth_security_events_account_idx` ON `auth_security_events` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `auth_security_events_pending_idx` ON `auth_security_events` (`notice_state`,`next_attempt_at`);
