CREATE TABLE `campaign_rulesets` (
	`campaign_id` text PRIMARY KEY NOT NULL,
	`system` text NOT NULL,
	`ruleset_version` integer NOT NULL,
	`sheet_version` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_system_known" CHECK("campaign_rulesets"."system" IN ('dnd-3.5', 'pathfinder-2e-remaster')),
	CONSTRAINT "campaign_versions_positive" CHECK("campaign_rulesets"."ruleset_version" > 0 AND "campaign_rulesets"."sheet_version" > 0)
);
--> statement-breakpoint
CREATE TABLE `character_sheets` (
	`character_id` text PRIMARY KEY NOT NULL,
	`sheet` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`saved_at` integer NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "character_sheet_json" CHECK(length("character_sheets"."sheet") <= 24000 AND json_valid("character_sheets"."sheet") AND json_type("character_sheets"."sheet") = 'object'),
	CONSTRAINT "character_sheet_revision" CHECK("character_sheets"."revision" BETWEEN 1 AND 2147483647)
);

--> statement-breakpoint
CREATE TRIGGER campaign_pin_no_replace
BEFORE INSERT ON campaign_rulesets
WHEN EXISTS (SELECT 1 FROM campaign_rulesets WHERE campaign_id=NEW.campaign_id)
BEGIN
  SELECT RAISE(ABORT, 'campaign ruleset is immutable');
END;
--> statement-breakpoint
CREATE TRIGGER campaign_pin_no_update
BEFORE UPDATE ON campaign_rulesets
BEGIN
  SELECT RAISE(ABORT, 'campaign ruleset is immutable');
END;
--> statement-breakpoint
CREATE TRIGGER campaign_pin_no_detach
BEFORE DELETE ON campaign_rulesets
WHEN EXISTS (SELECT 1 FROM campaigns WHERE id=OLD.campaign_id)
BEGIN
  SELECT RAISE(ABORT, 'campaign ruleset is immutable');
END;
--> statement-breakpoint
CREATE TRIGGER character_no_campaign_move
BEFORE UPDATE OF campaign_id ON characters
WHEN NEW.campaign_id<>OLD.campaign_id
BEGIN
  SELECT RAISE(ABORT, 'character cannot move to another campaign');
END;
--> statement-breakpoint
CREATE TRIGGER character_sheet_pinned_insert
BEFORE INSERT ON character_sheets
WHEN NOT EXISTS (
  SELECT 1 FROM characters c JOIN campaign_rulesets p ON p.campaign_id=c.campaign_id
  WHERE c.id=NEW.character_id AND p.system=json_extract(NEW.sheet,'$.system')
    AND p.sheet_version=json_extract(NEW.sheet,'$.sheetVersion')
)
BEGIN
  SELECT RAISE(ABORT, 'character sheet does not match campaign rules');
END;
--> statement-breakpoint
CREATE TRIGGER character_sheet_pinned_update
BEFORE UPDATE ON character_sheets
WHEN NEW.character_id<>OLD.character_id OR NOT EXISTS (
  SELECT 1 FROM characters c JOIN campaign_rulesets p ON p.campaign_id=c.campaign_id
  WHERE c.id=NEW.character_id AND p.system=json_extract(NEW.sheet,'$.system')
    AND p.sheet_version=json_extract(NEW.sheet,'$.sheetVersion')
)
BEGIN
  SELECT RAISE(ABORT, 'character sheet does not match campaign rules');
END;
