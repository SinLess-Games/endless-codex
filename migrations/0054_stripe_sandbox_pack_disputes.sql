CREATE TABLE `stripe_sandbox_pack_disputes` (
	`dispute_id` text NOT NULL,
	`status` text NOT NULL,
	`transaction_id` text NOT NULL,
	`charge_id` text NOT NULL,
	`account_id` text NOT NULL,
	`usd_cents` integer NOT NULL,
	`reason` text NOT NULL,
	`provider_created_at` integer NOT NULL,
	`observed_at` integer NOT NULL,
	PRIMARY KEY(`dispute_id`, `status`),
	FOREIGN KEY (`transaction_id`) REFERENCES `billing_purchases`(`transaction_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "stripe_pack_dispute_status" CHECK("stripe_sandbox_pack_disputes"."status" IN ('needs_response','under_review','won','lost')),
	CONSTRAINT "stripe_pack_dispute_amount" CHECK(typeof("stripe_sandbox_pack_disputes"."usd_cents")='integer' AND "stripe_sandbox_pack_disputes"."usd_cents">0),
	CONSTRAINT "stripe_pack_dispute_reason" CHECK(length("stripe_sandbox_pack_disputes"."reason") BETWEEN 1 AND 64),
	CONSTRAINT "stripe_pack_dispute_time" CHECK("stripe_sandbox_pack_disputes"."provider_created_at">0 AND "stripe_sandbox_pack_disputes"."observed_at">="stripe_sandbox_pack_disputes"."provider_created_at")
);
--> statement-breakpoint
CREATE INDEX `stripe_pack_dispute_transaction_idx` ON `stripe_sandbox_pack_disputes` (`transaction_id`);
--> statement-breakpoint
CREATE TRIGGER stripe_pack_dispute_guard BEFORE INSERT ON stripe_sandbox_pack_disputes
BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM billing_purchases p WHERE p.transaction_id=NEW.transaction_id
    AND p.kind IN ('credits','shards') AND p.usd_cents=NEW.usd_cents
    AND p.created_at<=NEW.observed_at
 ) THEN RAISE(ABORT,'dispute purchase mismatch') END;
 SELECT CASE WHEN EXISTS (
  SELECT 1 FROM stripe_sandbox_pack_disputes d WHERE
   (d.dispute_id=NEW.dispute_id AND (d.transaction_id<>NEW.transaction_id OR
    d.charge_id<>NEW.charge_id OR d.account_id<>NEW.account_id OR
    d.usd_cents<>NEW.usd_cents OR d.provider_created_at<>NEW.provider_created_at))
   OR (d.transaction_id=NEW.transaction_id AND d.dispute_id<>NEW.dispute_id)
 ) THEN RAISE(ABORT,'dispute evidence mismatch') END;
 SELECT CASE WHEN EXISTS (
  SELECT 1 FROM stripe_sandbox_pack_disputes d WHERE d.dispute_id=NEW.dispute_id
   AND d.status IN ('won','lost') AND d.status<>NEW.status
 ) THEN RAISE(ABORT,'dispute already terminal') END;
END;
--> statement-breakpoint
CREATE TRIGGER stripe_pack_dispute_no_update BEFORE UPDATE ON stripe_sandbox_pack_disputes
BEGIN SELECT RAISE(ABORT,'dispute evidence is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_pack_dispute_no_delete BEFORE DELETE ON stripe_sandbox_pack_disputes
BEGIN SELECT RAISE(ABORT,'dispute evidence is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_pack_dispute_apply AFTER INSERT ON stripe_sandbox_pack_disputes
BEGIN
 -- A confirmed loss uses the existing full-pack reversal ledger; conflicts
 -- with another reversal require manual reconciliation, never a second debit.
 SELECT CASE WHEN NEW.status='lost' AND EXISTS(
   SELECT 1 FROM billing_purchase_reversals r WHERE r.transaction_id=NEW.transaction_id
    AND (r.reason<>'chargeback' OR r.reversal_id<>'stripe:'||NEW.dispute_id)
 ) THEN RAISE(ABORT,'dispute reversal conflict') END;
 INSERT INTO billing_purchase_reversals(transaction_id,reversal_id,reason,created_at)
 SELECT NEW.transaction_id,'stripe:'||NEW.dispute_id,'chargeback',NEW.observed_at WHERE NEW.status='lost'
 ON CONFLICT(transaction_id) DO NOTHING;
 -- Fraudulent disputes trigger a reviewable restriction only once per
 -- dispute. Staff can subsequently lift it; replay must not undo that review.
 INSERT INTO billing_restriction_audit(id,user_id,actor_id,restricted,reason,created_at)
 SELECT 'stripe-dispute:'||NEW.dispute_id,w.user_id,'system:stripe-sandbox-dispute',1,
  'Verified sandbox fraudulent pack dispute',NEW.observed_at
 FROM billing_purchases p JOIN billing_wallets w ON w.user_id=p.user_id
 WHERE p.transaction_id=NEW.transaction_id AND NEW.reason='fraudulent'
  AND NEW.status IN ('needs_response','under_review','lost') AND w.restricted=0
  AND NOT EXISTS (
    SELECT 1 FROM stripe_sandbox_pack_disputes d WHERE d.dispute_id=NEW.dispute_id
    AND d.status<>NEW.status AND d.reason='fraudulent'
    AND d.status IN ('needs_response','under_review','lost')
  )
 ON CONFLICT(id) DO NOTHING;
END;
