CREATE TABLE `character_coin_balances` (
	`character_id` text NOT NULL,
	`denomination` text NOT NULL,
	`balance` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`character_id`, `denomination`),
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "character_coin_type" CHECK("character_coin_balances"."denomination" IN ('cp','sp','gp','pp')),
	CONSTRAINT "character_coin_balance" CHECK("character_coin_balances"."balance" BETWEEN 0 AND 999999999)
);
--> statement-breakpoint
CREATE TABLE `ruleset_catalog_items` (
	`system` text NOT NULL,
	`ruleset_version` integer NOT NULL,
	`item_id` text NOT NULL,
	PRIMARY KEY(`system`, `ruleset_version`, `item_id`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "catalog_item_system" CHECK("ruleset_catalog_items"."system" IN ('dnd-3.5','pathfinder-2e-remaster')),
	CONSTRAINT "catalog_item_version" CHECK("ruleset_catalog_items"."ruleset_version">0)
);
--> statement-breakpoint
CREATE TABLE `__new_campaign_gameplay_events` (
	`campaign_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`kind` text NOT NULL,
	`actor_id` text NOT NULL,
	`character_id` text NOT NULL,
	`amount` integer NOT NULL,
	`resulting_experience` integer,
	`resulting_sheet_revision` integer,
	`item_id` text,
	`denomination` text,
	`resulting_balance` integer,
	`recorded_at` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `operation_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_gameplay_sequence_bound" CHECK("__new_campaign_gameplay_events"."sequence" >= 1),
	CONSTRAINT "campaign_gameplay_reward_shape" CHECK((
      "__new_campaign_gameplay_events"."kind"='grant-experience' AND "__new_campaign_gameplay_events"."amount" BETWEEN 1 AND 99999999
      AND "__new_campaign_gameplay_events"."resulting_experience" IS NOT NULL AND "__new_campaign_gameplay_events"."resulting_experience" BETWEEN "__new_campaign_gameplay_events"."amount" AND 99999999
      AND "__new_campaign_gameplay_events"."resulting_sheet_revision" IS NOT NULL AND "__new_campaign_gameplay_events"."resulting_sheet_revision" BETWEEN 2 AND 2147483647
      AND "__new_campaign_gameplay_events"."item_id" IS NULL AND "__new_campaign_gameplay_events"."denomination" IS NULL AND "__new_campaign_gameplay_events"."resulting_balance" IS NULL
    ) OR (
      "__new_campaign_gameplay_events"."kind"='grant-item' AND "__new_campaign_gameplay_events"."amount" BETWEEN 1 AND 10000
      AND "__new_campaign_gameplay_events"."resulting_experience" IS NULL AND "__new_campaign_gameplay_events"."resulting_sheet_revision" IS NULL
      AND "__new_campaign_gameplay_events"."item_id" IS NOT NULL AND "__new_campaign_gameplay_events"."denomination" IS NULL
      AND "__new_campaign_gameplay_events"."resulting_balance" IS NOT NULL AND "__new_campaign_gameplay_events"."resulting_balance" BETWEEN "__new_campaign_gameplay_events"."amount" AND 999999
    ) OR (
      "__new_campaign_gameplay_events"."kind"='grant-currency' AND "__new_campaign_gameplay_events"."amount" BETWEEN 1 AND 1000000
      AND "__new_campaign_gameplay_events"."resulting_experience" IS NULL AND "__new_campaign_gameplay_events"."resulting_sheet_revision" IS NULL
      AND "__new_campaign_gameplay_events"."item_id" IS NULL AND "__new_campaign_gameplay_events"."denomination" IS NOT NULL AND "__new_campaign_gameplay_events"."denomination" IN ('cp','sp','gp','pp')
      AND "__new_campaign_gameplay_events"."resulting_balance" IS NOT NULL AND "__new_campaign_gameplay_events"."resulting_balance" BETWEEN "__new_campaign_gameplay_events"."amount" AND 999999999
    ))
);
--> statement-breakpoint
INSERT INTO `__new_campaign_gameplay_events`("campaign_id", "operation_id", "sequence", "kind", "actor_id", "character_id", "amount", "resulting_experience", "resulting_sheet_revision", "item_id", "denomination", "resulting_balance", "recorded_at") SELECT "campaign_id", "operation_id", "sequence", "kind", "actor_id", "character_id", "amount", "resulting_experience", "resulting_sheet_revision", NULL, NULL, NULL, "recorded_at" FROM `campaign_gameplay_events`;--> statement-breakpoint
DROP TABLE `campaign_gameplay_events`;--> statement-breakpoint
ALTER TABLE `__new_campaign_gameplay_events` RENAME TO `campaign_gameplay_events`;--> statement-breakpoint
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
--> statement-breakpoint
CREATE TRIGGER apply_campaign_item_event
AFTER INSERT ON campaign_gameplay_events
WHEN NEW.kind='grant-item'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM characters ch JOIN campaigns c ON c.id=ch.campaign_id
    JOIN campaign_rulesets p ON p.campaign_id=c.id
    JOIN ruleset_catalog_items r ON r.system=p.system AND r.ruleset_version=p.ruleset_version
    WHERE ch.id=NEW.character_id AND ch.deleted_at IS NULL AND c.id=NEW.campaign_id
      AND c.deleted_at IS NULL AND r.item_id=NEW.item_id
  ) THEN RAISE(ABORT,'gameplay item does not match the active campaign catalog') END;
  UPDATE character_inventory
  SET quantity=quantity+NEW.amount,updated_at=NEW.recorded_at
  WHERE id=(SELECT id FROM character_inventory
    WHERE character_id=NEW.character_id AND item_id=NEW.item_id ORDER BY id LIMIT 1);
  INSERT INTO character_inventory(id,character_id,item_id,quantity,created_at,updated_at)
    SELECT lower(hex(randomblob(16))),NEW.character_id,NEW.item_id,NEW.amount,NEW.recorded_at,NEW.recorded_at
    WHERE changes()=0;
  SELECT CASE WHEN
    (SELECT sum(quantity) FROM character_inventory WHERE character_id=NEW.character_id AND item_id=NEW.item_id)
      IS NOT NEW.resulting_balance
    THEN RAISE(ABORT,'gameplay item quantity does not match inventory') END;
  UPDATE campaigns SET updated_at=max(updated_at,NEW.recorded_at) WHERE id=NEW.campaign_id;
END;
--> statement-breakpoint
CREATE TRIGGER apply_campaign_currency_event
AFTER INSERT ON campaign_gameplay_events
WHEN NEW.kind='grant-currency'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM characters ch JOIN campaigns c ON c.id=ch.campaign_id
    JOIN campaign_rulesets p ON p.campaign_id=c.id
    WHERE ch.id=NEW.character_id AND ch.deleted_at IS NULL AND c.id=NEW.campaign_id AND c.deleted_at IS NULL
  ) THEN RAISE(ABORT,'gameplay coin recipient is not in the active campaign') END;
  INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at)
    VALUES(NEW.character_id,NEW.denomination,NEW.amount,NEW.recorded_at)
    ON CONFLICT(character_id,denomination) DO UPDATE
    SET balance=character_coin_balances.balance+NEW.amount,updated_at=NEW.recorded_at;
  SELECT CASE WHEN
    (SELECT balance FROM character_coin_balances WHERE character_id=NEW.character_id AND denomination=NEW.denomination)
      IS NOT NEW.resulting_balance
    THEN RAISE(ABORT,'gameplay coin balance does not match wallet') END;
  UPDATE campaigns SET updated_at=max(updated_at,NEW.recorded_at) WHERE id=NEW.campaign_id;
END;
