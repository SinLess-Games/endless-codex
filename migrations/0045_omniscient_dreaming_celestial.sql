CREATE TABLE `billing_adjustments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`approver_id` text,
	`currency` text NOT NULL,
	`amount` integer NOT NULL,
	`reason` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`applied_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `billing_wallets`(`user_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`approver_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_adjustment_values" CHECK("billing_adjustments"."currency" IN ('aiCredits','astralShards') AND typeof("billing_adjustments"."amount")='integer' AND "billing_adjustments"."amount"<>0 AND abs("billing_adjustments"."amount")<=9007199254740991 AND length(trim("billing_adjustments"."reason")) BETWEEN 1 AND 500 AND "billing_adjustments"."actor_id"<>"billing_adjustments"."user_id" AND ("billing_adjustments"."approver_id" IS NULL OR ("billing_adjustments"."approver_id"<>"billing_adjustments"."actor_id" AND "billing_adjustments"."approver_id"<>"billing_adjustments"."user_id")) AND (("billing_adjustments"."status"='pending' AND "billing_adjustments"."applied_at" IS NULL) OR ("billing_adjustments"."status"='applied' AND "billing_adjustments"."applied_at" IS NOT NULL)))
);
--> statement-breakpoint
CREATE INDEX `billing_adjustments_actor_period_idx` ON `billing_adjustments` (`actor_id`,`currency`,`applied_at`);
--> statement-breakpoint
CREATE TRIGGER billing_adjustments_no_update BEFORE UPDATE ON billing_adjustments
BEGIN SELECT RAISE(ABORT,'billing adjustment is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_adjustments_no_delete BEFORE DELETE ON billing_adjustments
BEGIN SELECT RAISE(ABORT,'billing adjustment is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_adjustment_apply AFTER INSERT ON billing_adjustments
WHEN NEW.status='applied'
BEGIN
  SELECT CASE WHEN NEW.applied_at<>NEW.created_at THEN RAISE(ABORT,'invalid adjustment time') END;
  SELECT CASE WHEN NEW.approver_id IS NULL AND (
    abs(NEW.amount)>CASE WHEN NEW.currency='aiCredits' THEN 5000 ELSE 500 END
    OR coalesce((SELECT sum(abs(amount)) FROM billing_adjustments
      WHERE actor_id=NEW.actor_id AND currency=NEW.currency AND status='applied'
      AND id<>NEW.id AND applied_at>=NEW.applied_at-(NEW.applied_at%86400000)
      AND applied_at<NEW.applied_at-(NEW.applied_at%86400000)+86400000),0)+abs(NEW.amount)>
      CASE WHEN NEW.currency='aiCredits' THEN 10000 ELSE 1000 END
    OR coalesce((SELECT sum(abs(amount)) FROM billing_adjustments
      WHERE actor_id=NEW.actor_id AND currency=NEW.currency AND status='applied'
      AND id<>NEW.id AND strftime('%Y-%m',applied_at/1000,'unixepoch')=strftime('%Y-%m',NEW.applied_at/1000,'unixepoch')),0)+abs(NEW.amount)>
      CASE WHEN NEW.currency='aiCredits' THEN 25000 ELSE 2500 END
  ) THEN RAISE(ABORT,'second approval required') END;
  UPDATE billing_wallets SET
    purchased=purchased+CASE WHEN NEW.currency='aiCredits' THEN NEW.amount ELSE 0 END,
    shards=shards+CASE WHEN NEW.currency='astralShards' THEN NEW.amount ELSE 0 END
  WHERE user_id=NEW.user_id AND restricted=0;
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'adjustment wallet unavailable') END;
END;
