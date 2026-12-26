CREATE TABLE `billing_purchase_reversals` (
	`transaction_id` text PRIMARY KEY NOT NULL,
	`reversal_id` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `billing_purchases`(`transaction_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_purchase_reversal_reason" CHECK("billing_purchase_reversals"."reason" IN ('refund','chargeback'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `billing_purchase_reversals_reversal_id_unique` ON `billing_purchase_reversals` (`reversal_id`);
--> statement-breakpoint
CREATE TRIGGER billing_reversal_no_update BEFORE UPDATE ON billing_purchase_reversals
BEGIN SELECT RAISE(ABORT,'billing reversal is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_reversal_no_delete BEFORE DELETE ON billing_purchase_reversals
BEGIN SELECT RAISE(ABORT,'billing reversal is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_apply_reversal AFTER INSERT ON billing_purchase_reversals
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM billing_purchases p WHERE p.transaction_id=NEW.transaction_id
      AND p.kind IN ('credits','shards') AND p.created_at<=NEW.created_at
  ) THEN RAISE(ABORT,'unsupported purchase reversal') END;
  UPDATE billing_wallets SET
    purchased=purchased-CASE WHEN p.kind='credits' THEN p.units ELSE 0 END,
    shards=shards-CASE WHEN p.kind='shards' THEN p.units ELSE 0 END
  FROM billing_purchases p
  WHERE p.transaction_id=NEW.transaction_id AND billing_wallets.user_id=p.user_id;
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'reversal wallet missing') END;
END;
