CREATE TABLE `campaign_progress` (
	`campaign_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`document` text NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_progress_revision" CHECK("campaign_progress"."revision">0),
	CONSTRAINT "campaign_progress_document" CHECK(length(CAST("campaign_progress"."document" AS BLOB))<=60000 AND json_valid("campaign_progress"."document")
      AND json_type("campaign_progress"."document",'$.quests')='array' AND json_array_length("campaign_progress"."document",'$.quests')<=50
      AND json_type("campaign_progress"."document",'$.encounters')='array' AND json_array_length("campaign_progress"."document",'$.encounters')<=50)
);
--> statement-breakpoint
DROP TRIGGER campaign_apply_approved_restore;
--> statement-breakpoint
CREATE TRIGGER campaign_apply_approved_restore
AFTER INSERT ON campaign_restore_runs
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM campaign_restore_requests r JOIN campaigns c ON c.id=r.campaign_id
    JOIN campaign_checkpoints cp ON cp.id=r.checkpoint_id AND cp.campaign_id=c.id
    JOIN campaign_restore_delegates d ON d.campaign_id=c.id
      AND d.user_id=r.requested_by AND d.appointment_id=r.appointment_id
    WHERE r.id=NEW.request_id AND c.id=NEW.campaign_id AND c.deleted_at IS NULL
      AND r.checkpoint_id=NEW.checkpoint_id AND r.approved_by=c.owner_id
      AND r.approved_at IS NOT NULL AND r.approved_at<=NEW.restored_at
      AND cp.event_sequence=NEW.target_event_sequence
      AND coalesce(json_extract(cp.snapshot,'$.restoreSequence'),0)=NEW.parent_sequence
      AND NEW.before_snapshot IS NOT NULL
  ) THEN RAISE(ABORT,'missing current campaign restore approval') END;

  -- Deliberately refuse roster changes. Never create or undelete a character.
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM characters ch WHERE ch.campaign_id=NEW.campaign_id AND ch.deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM campaign_checkpoints cp, json_each(cp.snapshot,'$.characters') saved
      WHERE cp.id=NEW.checkpoint_id AND json_extract(saved.value,'$.id')=ch.id
    )
  ) OR EXISTS (
    SELECT 1 FROM campaign_checkpoints cp, json_each(cp.snapshot,'$.characters') saved
    WHERE cp.id=NEW.checkpoint_id AND NOT EXISTS (
      SELECT 1 FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id
      WHERE ch.id=json_extract(saved.value,'$.id') AND ch.campaign_id=NEW.campaign_id AND ch.deleted_at IS NULL
    )
  ) THEN RAISE(ABORT,'campaign character roster changed') END;

  UPDATE character_sheets AS sheet
  SET sheet=(SELECT json_extract(saved.value,'$.sheet')
    FROM campaign_checkpoints cp,json_each(cp.snapshot,'$.characters') saved
    WHERE cp.id=NEW.checkpoint_id AND json_extract(saved.value,'$.id')=sheet.character_id),
    revision=revision+1,saved_at=NEW.restored_at
  WHERE character_id IN (SELECT id FROM characters WHERE campaign_id=NEW.campaign_id AND deleted_at IS NULL);

  DELETE FROM character_inventory
  WHERE character_id IN (SELECT id FROM characters WHERE campaign_id=NEW.campaign_id AND deleted_at IS NULL);
  INSERT INTO character_inventory(id,character_id,item_id,quantity,created_at,updated_at)
  SELECT inv.value->>'$.id',saved.value->>'$.id',inv.value->>'$.itemId',inv.value->>'$.quantity',
    NEW.restored_at,NEW.restored_at
  FROM campaign_checkpoints cp,json_each(cp.snapshot,'$.characters') saved,json_each(saved.value,'$.inventory') inv
  WHERE cp.id=NEW.checkpoint_id;

  DELETE FROM character_coin_balances
  WHERE character_id IN (SELECT id FROM characters WHERE campaign_id=NEW.campaign_id AND deleted_at IS NULL);
  INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at)
  SELECT saved.value->>'$.id',coin.value->>'$.denomination',coin.value->>'$.balance',NEW.restored_at
  FROM campaign_checkpoints cp,json_each(cp.snapshot,'$.characters') saved,json_each(saved.value,'$.coins') coin
  WHERE cp.id=NEW.checkpoint_id;


  -- Legacy checkpoints never contained progress. Leave it unchanged on rewind.
  INSERT INTO campaign_progress(campaign_id,revision,document)
  SELECT NEW.campaign_id,1,json_extract(cp.snapshot,'$.progress.document')
  FROM campaign_checkpoints cp
  WHERE cp.id=NEW.checkpoint_id AND json_type(cp.snapshot,'$.progress.document')='object'
  ON CONFLICT(campaign_id) DO UPDATE SET revision=campaign_progress.revision+1,document=excluded.document;

  -- The source may be the previous safety checkpoint; replace it only after
  -- reading all its data. The statement commits everything or nothing.
  DELETE FROM campaign_checkpoints WHERE campaign_id=NEW.campaign_id AND kind='safety';
  INSERT INTO campaign_checkpoints(id,campaign_id,name,kind,pinned,snapshot,event_sequence,created_at)
  VALUES(NEW.safety_id,NEW.campaign_id,'Before restore','safety',0,
    NEW.before_snapshot,NEW.previous_event_sequence,NEW.restored_at);
  UPDATE campaign_restore_runs SET before_snapshot=NULL WHERE request_id=NEW.request_id;
END;
