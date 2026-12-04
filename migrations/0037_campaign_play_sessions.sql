CREATE TABLE `campaign_play_sessions` (
	`id` text NOT NULL,
	`campaign_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`checkpoint_id` text,
	PRIMARY KEY(`campaign_id`, `id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_play_session_receipt" CHECK(("campaign_play_sessions"."ended_at" IS NULL AND "campaign_play_sessions"."checkpoint_id" IS NULL)
      OR ("campaign_play_sessions"."ended_at" IS NOT NULL AND "campaign_play_sessions"."ended_at">="campaign_play_sessions"."started_at" AND "campaign_play_sessions"."checkpoint_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_play_session_open_idx` ON `campaign_play_sessions` (`campaign_id`) WHERE "campaign_play_sessions"."ended_at" IS NULL;