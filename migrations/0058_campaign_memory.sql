CREATE TABLE `campaign_memories` (
	`campaign_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`branch` integer NOT NULL,
	`memory_key` text NOT NULL,
	`character_id` text,
	`audience` text NOT NULL,
	`fingerprint` text NOT NULL,
	`document` text NOT NULL,
	`recorded_at` integer NOT NULL,
	`indexed_at` integer,
	`next_attempt_at` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `operation_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_memory_valid" CHECK("campaign_memories"."sequence">0 AND "campaign_memories"."branch">=0 AND "campaign_memories"."audience" IN ('party','owner') AND length("campaign_memories"."fingerprint")=64 AND json_valid("campaign_memories"."document") AND length("campaign_memories"."document")<=8000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_memory_sequence` ON `campaign_memories` (`campaign_id`,`sequence`);--> statement-breakpoint
CREATE INDEX `campaign_memory_lookup` ON `campaign_memories` (`campaign_id`,`memory_key`,`sequence`);--> statement-breakpoint
CREATE INDEX `campaign_memory_pending` ON `campaign_memories` (`indexed_at`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `campaign_memory_restores` (
	`campaign_id` text NOT NULL,
	`branch` integer NOT NULL,
	`parent` integer NOT NULL,
	`target_sequence` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `branch`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_memory_restore_lineage" CHECK("campaign_memory_restores"."branch">"campaign_memory_restores"."parent" AND "campaign_memory_restores"."parent">=0 AND "campaign_memory_restores"."target_sequence">=0)
);

--> statement-breakpoint
-- Capture the target memory boundary before the existing restore trigger
-- replaces the safety checkpoint. Both triggers run inside the same transaction.
CREATE TRIGGER campaign_memory_restore_boundary BEFORE INSERT ON campaign_restore_runs
BEGIN
  INSERT INTO campaign_memory_restores(campaign_id,branch,parent,target_sequence)
  SELECT NEW.campaign_id,NEW.sequence,NEW.parent_sequence,
    coalesce(json_extract(cp.snapshot,'$.memorySequence'),0)
  FROM campaign_checkpoints cp WHERE cp.id=NEW.checkpoint_id AND cp.campaign_id=NEW.campaign_id;
END;

--> statement-breakpoint
INSERT INTO campaign_memory_restores(campaign_id,branch,parent,target_sequence)
SELECT campaign_id,sequence,parent_sequence,0 FROM campaign_restore_runs;
