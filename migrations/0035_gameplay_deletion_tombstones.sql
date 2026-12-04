CREATE TABLE `gameplay_deletion_tombstones` (
	`kind` text NOT NULL,
	`entity_id` text NOT NULL,
	`campaign_id` text NOT NULL,
	`recorded_at` integer NOT NULL,
	PRIMARY KEY(`kind`, `entity_id`),
	CONSTRAINT "gameplay_deletion_tombstone_scope" CHECK("gameplay_deletion_tombstones"."kind" IN ('campaign','character') AND
      ("gameplay_deletion_tombstones"."kind"<>'campaign' OR "gameplay_deletion_tombstones"."entity_id"="gameplay_deletion_tombstones"."campaign_id") AND "gameplay_deletion_tombstones"."recorded_at">0)
);
--> statement-breakpoint
CREATE INDEX `gameplay_deletion_campaign_idx` ON `gameplay_deletion_tombstones` (`campaign_id`,`kind`);
--> statement-breakpoint
CREATE TRIGGER gameplay_tombstones_immutable_update
BEFORE UPDATE ON gameplay_deletion_tombstones
BEGIN SELECT RAISE(ABORT,'gameplay deletion records are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER gameplay_tombstones_immutable_delete
BEFORE DELETE ON gameplay_deletion_tombstones
BEGIN SELECT RAISE(ABORT,'gameplay deletion records are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER gameplay_tombstones_immutable_replace
BEFORE INSERT ON gameplay_deletion_tombstones
WHEN EXISTS(
  SELECT 1 FROM gameplay_deletion_tombstones t WHERE t.kind=NEW.kind AND t.entity_id=NEW.entity_id
    AND (t.campaign_id<>NEW.campaign_id OR t.recorded_at<>NEW.recorded_at)
)
BEGIN SELECT RAISE(ABORT,'gameplay deletion records are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER gameplay_campaign_tombstone_after_delete
AFTER DELETE ON campaigns
BEGIN
  INSERT OR IGNORE INTO gameplay_deletion_tombstones(kind,entity_id,campaign_id,recorded_at)
  SELECT 'campaign',OLD.id,OLD.id,CAST(strftime('%s','now') AS INTEGER)*1000
  WHERE NOT EXISTS(SELECT 1 FROM gameplay_deletion_tombstones WHERE kind='campaign' AND entity_id=OLD.id);
END;
--> statement-breakpoint
CREATE TRIGGER gameplay_character_tombstone_after_delete
AFTER DELETE ON characters
BEGIN
  INSERT OR IGNORE INTO gameplay_deletion_tombstones(kind,entity_id,campaign_id,recorded_at)
  SELECT 'character',OLD.id,OLD.campaign_id,CAST(strftime('%s','now') AS INTEGER)*1000
  WHERE NOT EXISTS(SELECT 1 FROM gameplay_deletion_tombstones WHERE kind='character' AND entity_id=OLD.id);
END;
--> statement-breakpoint
CREATE TRIGGER gameplay_tombstone_quarantine
AFTER INSERT ON gameplay_deletion_tombstones
BEGIN
  UPDATE campaigns SET deleted_at=NEW.recorded_at
    WHERE NEW.kind='campaign' AND id=NEW.entity_id AND deleted_at IS NULL;
  UPDATE characters SET deleted_at=NEW.recorded_at
    WHERE NEW.kind='character' AND id=NEW.entity_id AND deleted_at IS NULL;
  DELETE FROM campaign_checkpoints WHERE campaign_id=NEW.campaign_id AND (
    NEW.kind='campaign' OR EXISTS(
      SELECT 1 FROM json_each(campaign_checkpoints.snapshot,'$.characters') ch
      WHERE ch.value->>'$.id'=NEW.entity_id
    ));
END;
--> statement-breakpoint
CREATE TRIGGER gameplay_block_campaign_insert
BEFORE INSERT ON campaigns
WHEN EXISTS(SELECT 1 FROM gameplay_deletion_tombstones t WHERE t.kind='campaign' AND t.entity_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'permanently deleted campaign'); END;
--> statement-breakpoint
CREATE TRIGGER gameplay_block_campaign_reopen
BEFORE UPDATE OF id,deleted_at ON campaigns
WHEN (NEW.deleted_at IS NULL OR NEW.id<>OLD.id) AND EXISTS(
  SELECT 1 FROM gameplay_deletion_tombstones t WHERE t.kind='campaign' AND t.entity_id IN (OLD.id,NEW.id)
)
BEGIN SELECT RAISE(ABORT,'permanently deleted campaign'); END;
--> statement-breakpoint
CREATE TRIGGER gameplay_block_character_insert
BEFORE INSERT ON characters
WHEN EXISTS(SELECT 1 FROM gameplay_deletion_tombstones t WHERE
  (t.kind='character' AND t.entity_id=NEW.id) OR (t.kind='campaign' AND t.entity_id=NEW.campaign_id))
BEGIN SELECT RAISE(ABORT,'permanently deleted character or campaign'); END;
--> statement-breakpoint
CREATE TRIGGER gameplay_block_character_reopen
BEFORE UPDATE OF id,deleted_at ON characters
WHEN (NEW.deleted_at IS NULL OR NEW.id<>OLD.id) AND EXISTS(
  SELECT 1 FROM gameplay_deletion_tombstones t WHERE
    (t.kind='character' AND t.entity_id IN (OLD.id,NEW.id)) OR
    (t.kind='campaign' AND t.entity_id=NEW.campaign_id)
)
BEGIN SELECT RAISE(ABORT,'permanently deleted character or campaign'); END;
--> statement-breakpoint
CREATE TRIGGER gameplay_block_tombstoned_checkpoint
BEFORE INSERT ON campaign_checkpoints
WHEN EXISTS(
  SELECT 1 FROM gameplay_deletion_tombstones t WHERE t.kind='campaign' AND t.entity_id=NEW.campaign_id
) OR EXISTS (
  SELECT 1 FROM json_each(NEW.snapshot,'$.characters') ch
  JOIN gameplay_deletion_tombstones t ON t.kind='character' AND t.entity_id=ch.value->>'$.id'
)
BEGIN SELECT RAISE(ABORT,'checkpoint contains permanently deleted gameplay'); END;
