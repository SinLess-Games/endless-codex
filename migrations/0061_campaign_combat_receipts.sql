CREATE TABLE `campaign_combat_receipts` (
	`campaign_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`attacker_id` text NOT NULL,
	`target_id` text NOT NULL,
	`branch` integer NOT NULL,
	`request` text NOT NULL,
	`result` text NOT NULL,
	`commit_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `operation_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "combat_receipt_valid" CHECK("campaign_combat_receipts"."branch">=0 AND "campaign_combat_receipts"."attacker_id"<>"campaign_combat_receipts"."target_id" AND json_valid("campaign_combat_receipts"."request") AND json_valid("campaign_combat_receipts"."result") AND length("campaign_combat_receipts"."request")<4000 AND length("campaign_combat_receipts"."result")<4000)
);
