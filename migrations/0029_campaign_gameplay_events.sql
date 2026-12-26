CREATE TABLE `campaign_gameplay_events` (
	`campaign_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`kind` text NOT NULL,
	`actor_id` text NOT NULL,
	`character_id` text NOT NULL,
	`amount` integer NOT NULL,
	`resulting_experience` integer NOT NULL,
	`resulting_sheet_revision` integer NOT NULL,
	`recorded_at` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `operation_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_gameplay_event_kind" CHECK("campaign_gameplay_events"."kind" = 'grant-experience'),
	CONSTRAINT "campaign_gameplay_experience_bound" CHECK("campaign_gameplay_events"."amount" BETWEEN 1 AND 99999999 AND "campaign_gameplay_events"."resulting_experience" BETWEEN "campaign_gameplay_events"."amount" AND 99999999),
	CONSTRAINT "campaign_gameplay_sequence_bound" CHECK("campaign_gameplay_events"."sequence" >= 1 AND "campaign_gameplay_events"."resulting_sheet_revision" BETWEEN 2 AND 2147483647)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_gameplay_sequence_idx` ON `campaign_gameplay_events` (`campaign_id`,`sequence`);
--> statement-breakpoint
CREATE TRIGGER apply_campaign_experience_event
AFTER INSERT ON campaign_gameplay_events
WHEN NEW.kind='grant-experience'
BEGIN
  UPDATE character_sheets
  SET sheet=json_set(sheet,'$.experience',NEW.resulting_experience),
      revision=NEW.resulting_sheet_revision,saved_at=NEW.recorded_at
  WHERE character_id=NEW.character_id
    AND revision+1=NEW.resulting_sheet_revision
    AND json_extract(sheet,'$.experience')+NEW.amount=NEW.resulting_experience
    AND EXISTS (SELECT 1 FROM characters ch JOIN campaigns c ON c.id=ch.campaign_id
      WHERE ch.id=NEW.character_id AND ch.deleted_at IS NULL
        AND c.id=NEW.campaign_id AND c.deleted_at IS NULL);
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'gameplay reward did not update the current sheet') END;
  UPDATE campaigns SET updated_at=max(updated_at,NEW.recorded_at) WHERE id=NEW.campaign_id;
END;
