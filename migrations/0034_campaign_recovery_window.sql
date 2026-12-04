CREATE TABLE `campaign_lifecycle_revisions` (
	`campaign_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_lifecycle_revision_positive" CHECK("campaign_lifecycle_revisions"."revision">0)
);

--> statement-breakpoint
CREATE TRIGGER campaign_lifecycle_change
AFTER UPDATE OF deleted_at ON campaigns
WHEN OLD.deleted_at IS NOT NEW.deleted_at
BEGIN
  INSERT INTO campaign_lifecycle_revisions (campaign_id,revision) VALUES (NEW.id,1)
  ON CONFLICT(campaign_id) DO UPDATE SET revision=revision+1;
END;
--> statement-breakpoint
CREATE TRIGGER character_lifecycle_change
AFTER UPDATE OF deleted_at ON characters
WHEN OLD.deleted_at IS NOT NEW.deleted_at
BEGIN
  INSERT INTO campaign_lifecycle_revisions (campaign_id,revision) VALUES (NEW.campaign_id,1)
  ON CONFLICT(campaign_id) DO UPDATE SET revision=revision+1;
END;
