CREATE TABLE `campaign_disputes` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`reporter_id` text NOT NULL,
	`summary` text NOT NULL,
	`resolution` text,
	`resolved_by` text,
	`resolved_at` integer,
	`opened_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "campaign_dispute_resolution_state" CHECK(("campaign_disputes"."resolution" IS NULL AND "campaign_disputes"."resolved_by" IS NULL AND "campaign_disputes"."resolved_at" IS NULL) OR ("campaign_disputes"."resolution" IS NOT NULL AND "campaign_disputes"."resolved_by" IS NOT NULL AND "campaign_disputes"."resolved_at" >= "campaign_disputes"."opened_at"))
);
--> statement-breakpoint
CREATE INDEX `campaign_disputes_scope_idx` ON `campaign_disputes` (`campaign_id`,`opened_at`);--> statement-breakpoint
CREATE TABLE `campaign_invitations` (
	`campaign_id` text NOT NULL,
	`target_id` text NOT NULL,
	`inviter_id` text NOT NULL,
	`id` text NOT NULL,
	`expires_at` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `target_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`target_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`campaign_id`,`inviter_id`) REFERENCES `campaign_members`(`campaign_id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_invitation_distinct_members" CHECK("campaign_invitations"."inviter_id" <> "campaign_invitations"."target_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_invitations_id_unique` ON `campaign_invitations` (`id`);--> statement-breakpoint
CREATE TABLE `campaign_membership_events` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`subject_id` text NOT NULL,
	`kind` text NOT NULL,
	`recorded_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "campaign_membership_event_kind" CHECK("campaign_membership_events"."kind" IN ('invite','accept-invite','remove-member','open-dispute','resolve-dispute'))
);
--> statement-breakpoint
CREATE INDEX `campaign_membership_events_inbox_idx` ON `campaign_membership_events` (`subject_id`,`recorded_at`);