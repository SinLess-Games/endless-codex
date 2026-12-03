CREATE TABLE `auth_connection_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`action` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_connection_event_provider" CHECK("auth_connection_events"."provider" IN ('discord','google','github')),
	CONSTRAINT "auth_connection_event_action" CHECK("auth_connection_events"."action" IN ('linked','unlinked'))
);
--> statement-breakpoint
CREATE INDEX `auth_connection_events_account_idx` ON `auth_connection_events` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `auth_connection_intents` (
	`hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`session_id` text NOT NULL,
	`password_revision` integer NOT NULL,
	`provider` text NOT NULL,
	`state_hash` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`expires_at` integer NOT NULL,
	`claim_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `auth_identities`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_connection_intent_provider" CHECK("auth_connection_intents"."provider" IN ('discord','google','github')),
	CONSTRAINT "auth_connection_intent_window" CHECK("auth_connection_intents"."expires_at" > "auth_connection_intents"."created_at" AND "auth_connection_intents"."expires_at" <= "auth_connection_intents"."created_at" + 300000),
	CONSTRAINT "auth_connection_intent_hash" CHECK(length("auth_connection_intents"."hash") = 64 AND ("auth_connection_intents"."state_hash" IS NULL OR length("auth_connection_intents"."state_hash") = 64))
);
--> statement-breakpoint
CREATE INDEX `auth_connection_intent_expiry_idx` ON `auth_connection_intents` (`expires_at`);