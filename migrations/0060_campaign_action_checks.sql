CREATE TABLE `campaign_action_checks` (
	`campaign_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`character_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`branch` integer NOT NULL,
	`sheet_revision` integer NOT NULL,
	`statistic` text NOT NULL,
	`action` text NOT NULL,
	`difficulty` integer,
	`approved_by` text,
	`result` text,
	`created_at` integer NOT NULL,
	`resolved_at` integer,
	PRIMARY KEY(`campaign_id`, `operation_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_action_check_valid" CHECK("campaign_action_checks"."branch">=0 AND "campaign_action_checks"."sheet_revision">0 AND length("campaign_action_checks"."action") BETWEEN 1 AND 500 AND ("campaign_action_checks"."difficulty" IS NULL OR "campaign_action_checks"."difficulty" BETWEEN 0 AND 1000) AND (("campaign_action_checks"."difficulty" IS NULL AND "campaign_action_checks"."approved_by" IS NULL) OR ("campaign_action_checks"."difficulty" IS NOT NULL AND "campaign_action_checks"."approved_by" IS NOT NULL)) AND (("campaign_action_checks"."result" IS NULL AND "campaign_action_checks"."resolved_at" IS NULL) OR ("campaign_action_checks"."result" IS NOT NULL AND json_valid("campaign_action_checks"."result") AND "campaign_action_checks"."resolved_at" IS NOT NULL AND "campaign_action_checks"."difficulty" IS NOT NULL)))
);
--> statement-breakpoint
CREATE INDEX `campaign_action_check_pending` ON `campaign_action_checks` (`campaign_id`,`branch`,`created_at`);