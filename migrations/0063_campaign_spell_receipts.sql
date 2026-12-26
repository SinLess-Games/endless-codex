CREATE TABLE `campaign_spell_receipts` (
	`campaign_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`caster_id` text NOT NULL,
	`target_id` text NOT NULL,
	`branch` integer NOT NULL,
	`request` text NOT NULL,
	`result` text NOT NULL,
	`commit_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `operation_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_spell_receipt_valid" CHECK("campaign_spell_receipts"."branch">=0 AND json_valid("campaign_spell_receipts"."request") AND json_valid("campaign_spell_receipts"."result") AND length("campaign_spell_receipts"."request")<4000 AND length("campaign_spell_receipts"."result")<4000)
);
