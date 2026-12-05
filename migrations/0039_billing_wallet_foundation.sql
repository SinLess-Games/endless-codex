CREATE TABLE `billing_entitlements` (
	`user_id` text PRIMARY KEY NOT NULL,
	`plan` text DEFAULT 'free' NOT NULL,
	`paid_until` integer,
	`grace_until` integer,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_entitlement_period" CHECK(("billing_entitlements"."plan" IN ('free','lifetime') AND "billing_entitlements"."paid_until" IS NULL AND "billing_entitlements"."grace_until" IS NULL) OR ("billing_entitlements"."plan" IN ('monthly','annual') AND "billing_entitlements"."paid_until" IS NOT NULL AND "billing_entitlements"."paid_until">0 AND ("billing_entitlements"."grace_until" IS NULL OR "billing_entitlements"."grace_until">"billing_entitlements"."paid_until")))
);
--> statement-breakpoint
CREATE TABLE `billing_ledger` (
	`user_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`daily_delta` integer NOT NULL,
	`accumulated_delta` integer NOT NULL,
	`purchased_delta` integer NOT NULL,
	`daily_period` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`user_id`, `operation_id`),
	FOREIGN KEY (`user_id`) REFERENCES `billing_wallets`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_reservation_allocation" CHECK("billing_ledger"."kind"='reservation' AND typeof("billing_ledger"."amount")='integer' AND "billing_ledger"."amount" BETWEEN 1 AND 9007199254740991 AND typeof("billing_ledger"."daily_delta")='integer' AND typeof("billing_ledger"."accumulated_delta")='integer' AND typeof("billing_ledger"."purchased_delta")='integer' AND "billing_ledger"."daily_delta"<=0 AND "billing_ledger"."accumulated_delta"<=0 AND "billing_ledger"."purchased_delta"<=0 AND -("billing_ledger"."daily_delta"+"billing_ledger"."accumulated_delta"+"billing_ledger"."purchased_delta")="billing_ledger"."amount")
);
--> statement-breakpoint
CREATE TABLE `billing_wallets` (
	`user_id` text PRIMARY KEY NOT NULL,
	`daily` integer DEFAULT 0 NOT NULL,
	`accumulated` integer DEFAULT 0 NOT NULL,
	`purchased` integer DEFAULT 0 NOT NULL,
	`shards` integer DEFAULT 0 NOT NULL,
	`daily_period` text NOT NULL,
	`restricted` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_wallet_safe_balances" CHECK(typeof("billing_wallets"."daily")='integer' AND "billing_wallets"."daily" BETWEEN 0 AND 9007199254740991 AND typeof("billing_wallets"."accumulated")='integer' AND abs("billing_wallets"."accumulated")<=9007199254740991 AND typeof("billing_wallets"."purchased")='integer' AND abs("billing_wallets"."purchased")<=9007199254740991 AND typeof("billing_wallets"."shards")='integer' AND abs("billing_wallets"."shards")<=9007199254740991 AND max(0,"billing_wallets"."daily")+max(0,"billing_wallets"."accumulated")+max(0,"billing_wallets"."purchased")<=9007199254740991),
	CONSTRAINT "billing_wallet_restricted_boolean" CHECK("billing_wallets"."restricted" IN (0,1))
);
--> statement-breakpoint
CREATE TRIGGER billing_ledger_no_update BEFORE UPDATE ON billing_ledger
BEGIN SELECT RAISE(ABORT,'billing ledger is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_ledger_no_delete BEFORE DELETE ON billing_ledger
BEGIN SELECT RAISE(ABORT,'billing ledger is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_apply_reservation AFTER INSERT ON billing_ledger
BEGIN
  UPDATE billing_wallets
  SET daily=daily+NEW.daily_delta,
      accumulated=accumulated+NEW.accumulated_delta,
      purchased=purchased+NEW.purchased_delta
  WHERE user_id=NEW.user_id AND restricted=0 AND daily_period=NEW.daily_period
    AND NEW.amount <= (daily+max(0,accumulated)+max(0,purchased))/5
    AND NEW.daily_delta=-min(daily,NEW.amount)
    AND NEW.accumulated_delta=-min(max(0,accumulated),NEW.amount+NEW.daily_delta)
    AND NEW.purchased_delta=-(NEW.amount+NEW.daily_delta+NEW.accumulated_delta);
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'reservation rejected') END;
END;
