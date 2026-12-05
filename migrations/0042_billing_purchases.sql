CREATE TABLE `billing_purchases` (
	`transaction_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`usd_cents` integer NOT NULL,
	`units` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `billing_wallets`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_purchase_values" CHECK("billing_purchases"."kind" IN ('credits','shards','lifetime') AND typeof("billing_purchases"."usd_cents")='integer' AND "billing_purchases"."usd_cents" BETWEEN 1 AND 9007199254740991 AND typeof("billing_purchases"."units")='integer' AND "billing_purchases"."units" BETWEEN 1 AND 9007199254740991)
);
--> statement-breakpoint
CREATE INDEX `billing_purchase_user_idx` ON `billing_purchases` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `billing_lifetime_once_idx` ON `billing_purchases` (`user_id`) WHERE "billing_purchases"."kind"='lifetime';
--> statement-breakpoint
CREATE TRIGGER billing_purchase_no_update BEFORE UPDATE ON billing_purchases
BEGIN SELECT RAISE(ABORT,'billing purchase is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_purchase_no_delete BEFORE DELETE ON billing_purchases
BEGIN SELECT RAISE(ABORT,'billing purchase is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_apply_purchase AFTER INSERT ON billing_purchases
BEGIN
  SELECT CASE WHEN NEW.kind='lifetime' AND EXISTS (
    SELECT 1 FROM billing_entitlements WHERE user_id=NEW.user_id AND plan<>'free'
  ) THEN RAISE(ABORT,'existing entitlement requires verified upgrade flow') END;
  UPDATE billing_wallets SET
    purchased=purchased+CASE WHEN NEW.kind='credits' THEN NEW.units ELSE 0 END,
    accumulated=accumulated+CASE WHEN NEW.kind='lifetime' THEN NEW.units ELSE 0 END,
    shards=shards+CASE WHEN NEW.kind='shards' THEN NEW.units ELSE 0 END
  WHERE user_id=NEW.user_id;
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'purchase wallet missing') END;
  INSERT INTO billing_entitlements(user_id,plan,paid_until,grace_until,updated_at)
    SELECT NEW.user_id,'lifetime',NULL,NULL,NEW.created_at WHERE NEW.kind='lifetime'
    ON CONFLICT(user_id) DO UPDATE SET plan='lifetime',paid_until=NULL,grace_until=NULL,updated_at=NEW.created_at;
END;
