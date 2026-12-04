CREATE TABLE `campaign_checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`pinned` integer DEFAULT false NOT NULL,
	`snapshot` text NOT NULL,
	`event_sequence` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "checkpoint_kind" CHECK("campaign_checkpoints"."kind" IN ('manual','automatic','safety')),
	CONSTRAINT "checkpoint_pin" CHECK("campaign_checkpoints"."pinned" IN (0,1) AND ("campaign_checkpoints"."kind"<>'safety' OR "campaign_checkpoints"."pinned"=0)),
	CONSTRAINT "checkpoint_name" CHECK(length(trim("campaign_checkpoints"."name")) BETWEEN 1 AND 100),
	CONSTRAINT "checkpoint_snapshot_size" CHECK(length(CAST("campaign_checkpoints"."snapshot" AS BLOB))<=900000 AND json_valid("campaign_checkpoints"."snapshot") AND json_type("campaign_checkpoints"."snapshot")='object'),
	CONSTRAINT "checkpoint_sequence" CHECK("campaign_checkpoints"."event_sequence">=0)
);
--> statement-breakpoint
CREATE INDEX `campaign_checkpoints_order_idx` ON `campaign_checkpoints` (`campaign_id`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_checkpoints_safety_idx` ON `campaign_checkpoints` (`campaign_id`) WHERE "campaign_checkpoints"."kind"='safety';
--> statement-breakpoint
CREATE TRIGGER campaign_checkpoint_rotate
BEFORE INSERT ON campaign_checkpoints
WHEN NEW.kind<>'safety'
  AND NOT EXISTS(SELECT 1 FROM campaign_checkpoints WHERE id=NEW.id)
  AND (SELECT count(*) FROM campaign_checkpoints WHERE campaign_id=NEW.campaign_id AND kind<>'safety')>=4
BEGIN
  DELETE FROM campaign_checkpoints
  WHERE id=(SELECT id FROM campaign_checkpoints WHERE campaign_id=NEW.campaign_id
      AND kind<>'safety' AND pinned=0 ORDER BY created_at,id LIMIT 1);
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'all campaign checkpoint slots are pinned') END;
END;
--> statement-breakpoint
CREATE TRIGGER campaign_checkpoint_matches_pin
BEFORE INSERT ON campaign_checkpoints
WHEN NOT EXISTS (
  SELECT 1 FROM campaign_rulesets p WHERE p.campaign_id=NEW.campaign_id
    AND p.system=json_extract(NEW.snapshot,'$.system')
    AND p.ruleset_version=json_extract(NEW.snapshot,'$.rulesetVersion')
    AND p.sheet_version=json_extract(NEW.snapshot,'$.sheetVersion')
    AND json_extract(NEW.snapshot,'$.journalSequence')=NEW.event_sequence
    AND json_extract(NEW.snapshot,'$.formatVersion')=1
    AND json_type(NEW.snapshot,'$.characters')='array'
)
BEGIN
  SELECT RAISE(ABORT,'campaign checkpoint does not match pinned ruleset');
END;
--> statement-breakpoint
CREATE TRIGGER campaign_checkpoint_immutable
BEFORE UPDATE OF campaign_id,id,snapshot,kind,name,event_sequence,created_at ON campaign_checkpoints
BEGIN
  SELECT RAISE(ABORT,'campaign checkpoint content is immutable');
END;
