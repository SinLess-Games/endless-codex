CREATE TABLE `campaign_combat_encounters` (
	`campaign_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`branch` integer NOT NULL,
	`version` integer NOT NULL,
	`request` text NOT NULL,
	`state` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `operation_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_encounter_valid" CHECK("campaign_combat_encounters"."branch">=0 AND "campaign_combat_encounters"."version">0 AND json_valid("campaign_combat_encounters"."request") AND json_valid("campaign_combat_encounters"."state") AND length("campaign_combat_encounters"."request")<12000 AND length("campaign_combat_encounters"."state")<16000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_encounter_revision` ON `campaign_combat_encounters` (`campaign_id`,`branch`,`version`);