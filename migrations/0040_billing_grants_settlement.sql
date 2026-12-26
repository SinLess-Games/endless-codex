CREATE TABLE `billing_grants` (
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`period` text NOT NULL,
	`amount` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`user_id`, `kind`, `period`),
	FOREIGN KEY (`user_id`) REFERENCES `billing_wallets`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_grant_amount" CHECK(typeof("billing_grants"."amount")='integer' AND "billing_grants"."amount" BETWEEN 0 AND 9007199254740991),
	CONSTRAINT "billing_grant_kind" CHECK("billing_grants"."kind" IN ('daily','premium-daily','premium-monthly'))
);
--> statement-breakpoint
CREATE TABLE `billing_settlements` (
	`user_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`actual` integer NOT NULL,
	`settled_period` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`user_id`, `operation_id`),
	FOREIGN KEY (`user_id`,`operation_id`) REFERENCES `billing_ledger`(`user_id`,`operation_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_settlement_actual" CHECK(typeof("billing_settlements"."actual")='integer' AND "billing_settlements"."actual" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
CREATE TRIGGER billing_grants_no_update BEFORE UPDATE ON billing_grants
BEGIN SELECT RAISE(ABORT,'billing grant is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_grants_no_delete BEFORE DELETE ON billing_grants
BEGIN SELECT RAISE(ABORT,'billing grant is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_settlements_no_update BEFORE UPDATE ON billing_settlements
BEGIN SELECT RAISE(ABORT,'billing settlement is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_settlements_no_delete BEFORE DELETE ON billing_settlements
BEGIN SELECT RAISE(ABORT,'billing settlement is immutable'); END;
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
  );
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'grant rejected') END;
END;
--> statement-breakpoint
CREATE TRIGGER billing_apply_settlement AFTER INSERT ON billing_settlements
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM billing_ledger r WHERE r.user_id=NEW.user_id AND r.operation_id=NEW.operation_id
    AND NEW.actual<=r.amount AND NEW.created_at>=r.created_at
  ) THEN RAISE(ABORT,'settlement rejected') END;
  UPDATE billing_wallets SET
    daily=daily+CASE WHEN billing_wallets.daily_period=NEW.settled_period AND billing_wallets.daily_period=r.daily_period
      THEN max(0,-r.daily_delta-NEW.actual) ELSE 0 END,
    accumulated=accumulated+max(0,-r.accumulated_delta-max(0,NEW.actual+r.daily_delta)),
    purchased=purchased+max(0,-r.purchased_delta-max(0,NEW.actual+r.daily_delta+r.accumulated_delta))
  FROM billing_ledger r
  WHERE billing_wallets.user_id=NEW.user_id AND r.user_id=NEW.user_id AND r.operation_id=NEW.operation_id;
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'settlement wallet missing') END;
END;
