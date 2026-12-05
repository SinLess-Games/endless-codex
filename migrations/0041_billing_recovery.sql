CREATE TABLE `billing_recoveries` (
	`event_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`previous_paid_until` integer NOT NULL,
	`recovered_at` integer NOT NULL,
	`new_paid_until` integer NOT NULL,
	`daily_amount` integer NOT NULL,
	`monthly_amount` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `billing_entitlements`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_recovery_window" CHECK("billing_recoveries"."recovered_at">="billing_recoveries"."previous_paid_until" AND "billing_recoveries"."recovered_at"<"billing_recoveries"."previous_paid_until"+604800000 AND "billing_recoveries"."new_paid_until">"billing_recoveries"."recovered_at"),
	CONSTRAINT "billing_recovery_amounts" CHECK(typeof("billing_recoveries"."daily_amount")='integer' AND "billing_recoveries"."daily_amount" BETWEEN 0 AND 9007199254740991 AND typeof("billing_recoveries"."monthly_amount")='integer' AND "billing_recoveries"."monthly_amount" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `billing_recovery_period_idx` ON `billing_recoveries` (`user_id`,`previous_paid_until`);--> statement-breakpoint
CREATE TRIGGER billing_recovery_no_update BEFORE UPDATE ON billing_recoveries
BEGIN SELECT RAISE(ABORT,'billing recovery is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_recovery_no_delete BEFORE DELETE ON billing_recoveries
BEGIN SELECT RAISE(ABORT,'billing recovery is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_apply_recovery AFTER INSERT ON billing_recoveries
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM billing_entitlements e JOIN billing_wallets w ON w.user_id=e.user_id
    WHERE e.user_id=NEW.user_id AND e.plan IN ('monthly','annual')
      AND e.paid_until=NEW.previous_paid_until
      AND e.grace_until=e.paid_until+604800000
      AND NEW.recovered_at>=e.updated_at
  ) THEN RAISE(ABORT,'recovery state changed') END;
  UPDATE billing_entitlements SET paid_until=NEW.new_paid_until,grace_until=NULL,updated_at=NEW.recovered_at
  WHERE user_id=NEW.user_id;
END;
--> statement-breakpoint
DROP TRIGGER billing_apply_grant;
--> statement-breakpoint
CREATE TRIGGER billing_apply_grant AFTER INSERT ON billing_grants
BEGIN
  UPDATE billing_wallets SET
    daily=CASE WHEN NEW.kind='daily' THEN NEW.amount ELSE daily END,
    daily_period=CASE WHEN NEW.kind='daily' THEN NEW.period ELSE daily_period END,
    accumulated=accumulated+CASE WHEN NEW.kind='premium-daily' THEN NEW.amount ELSE 0 END,
    shards=shards+CASE WHEN NEW.kind='premium-monthly' THEN NEW.amount ELSE 0 END
  WHERE user_id=NEW.user_id AND (
    (NEW.kind='daily' AND NEW.period>daily_period)
    OR (NEW.kind='premium-daily' AND NEW.period=daily_period AND EXISTS (
      SELECT 1 FROM billing_entitlements e WHERE e.user_id=NEW.user_id
      AND e.plan IN ('monthly','annual') AND e.paid_until>NEW.created_at AND e.grace_until IS NULL
    ))
    OR (NEW.kind='premium-monthly' AND NEW.period=substr(daily_period,1,7) AND EXISTS (
      SELECT 1 FROM billing_entitlements e WHERE e.user_id=NEW.user_id
      AND (e.plan='lifetime' OR (e.plan IN ('monthly','annual') AND e.paid_until>NEW.created_at AND e.grace_until IS NULL))
    ))
    OR EXISTS (
      SELECT 1 FROM billing_recoveries r WHERE r.user_id=NEW.user_id AND r.recovered_at=NEW.created_at
      AND (
        (NEW.kind='premium-daily' AND NEW.amount=r.daily_amount
          AND unixepoch(NEW.period)*1000 BETWEEN r.previous_paid_until AND r.recovered_at)
        OR (NEW.kind='premium-monthly' AND NEW.amount=r.monthly_amount
          AND unixepoch(NEW.period||'-01')*1000 BETWEEN r.previous_paid_until AND r.recovered_at)
      )
    )
  );
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'grant rejected') END;
END;
