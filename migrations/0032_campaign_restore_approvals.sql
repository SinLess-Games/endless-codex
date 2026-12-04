CREATE TABLE `campaign_restore_delegates` (
	`campaign_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`appointment_id` text NOT NULL,
	FOREIGN KEY (`campaign_id`,`user_id`) REFERENCES `campaign_members`(`campaign_id`,`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_restore_delegates_appointment_id_unique` ON `campaign_restore_delegates` (`appointment_id`);--> statement-breakpoint
CREATE TABLE `campaign_restore_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`checkpoint_id` text NOT NULL,
	`appointment_id` text NOT NULL,
	`requested_by` text NOT NULL,
	`requested_at` integer NOT NULL,
	`approved_by` text,
	`approved_at` integer,
	`fingerprint` text,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "campaign_restore_distinct_actors" CHECK("campaign_restore_requests"."requested_by"<>"campaign_restore_requests"."approved_by"),
	CONSTRAINT "campaign_restore_approval_evidence" CHECK(("campaign_restore_requests"."approved_at" IS NULL AND "campaign_restore_requests"."approved_by" IS NULL AND "campaign_restore_requests"."fingerprint" IS NULL) OR
        ("campaign_restore_requests"."approved_at">="campaign_restore_requests"."requested_at" AND "campaign_restore_requests"."fingerprint" IS NOT NULL AND length("campaign_restore_requests"."fingerprint")=64))
);
--> statement-breakpoint
CREATE INDEX `campaign_restore_requests_order_idx` ON `campaign_restore_requests` (`campaign_id`,`requested_at`,`id`);