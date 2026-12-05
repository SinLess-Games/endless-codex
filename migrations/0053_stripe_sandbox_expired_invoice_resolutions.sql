CREATE TABLE `stripe_sandbox_expired_invoice_resolutions` (
	`invoice_id` text PRIMARY KEY NOT NULL,
	`refund_id` text NOT NULL,
	`charge_id` text NOT NULL,
	`payment_intent_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`usd_cents` integer NOT NULL,
	`refund_created_at` integer NOT NULL,
	`resolved_at` integer NOT NULL,
	`reason` text NOT NULL,
	FOREIGN KEY (`invoice_id`) REFERENCES `stripe_sandbox_expired_invoice_reviews`(`invoice_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "stripe_review_resolution_amount" CHECK("stripe_sandbox_expired_invoice_resolutions"."usd_cents" IN (999,9999)),
	CONSTRAINT "stripe_review_resolution_time" CHECK("stripe_sandbox_expired_invoice_resolutions"."refund_created_at">0 AND "stripe_sandbox_expired_invoice_resolutions"."resolved_at">="stripe_sandbox_expired_invoice_resolutions"."refund_created_at"),
	CONSTRAINT "stripe_review_resolution_reason" CHECK(length(trim("stripe_sandbox_expired_invoice_resolutions"."reason")) BETWEEN 1 AND 500)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stripe_sandbox_expired_invoice_resolutions_refund_id_unique` ON `stripe_sandbox_expired_invoice_resolutions` (`refund_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `stripe_sandbox_expired_invoice_resolutions_charge_id_unique` ON `stripe_sandbox_expired_invoice_resolutions` (`charge_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `stripe_sandbox_expired_invoice_resolutions_payment_intent_id_unique` ON `stripe_sandbox_expired_invoice_resolutions` (`payment_intent_id`);--> statement-breakpoint
CREATE TRIGGER stripe_expired_invoice_resolution_evidence BEFORE INSERT ON stripe_sandbox_expired_invoice_resolutions
BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM stripe_sandbox_expired_invoice_reviews r
  WHERE r.invoice_id=NEW.invoice_id AND r.payment_intent_id=NEW.payment_intent_id
    AND r.usd_cents=NEW.usd_cents AND r.user_id<>NEW.actor_id
    AND NEW.refund_created_at>=r.paid_at AND NEW.resolved_at>=r.observed_at
 ) THEN RAISE(ABORT,'expired invoice resolution evidence mismatch') END;
END;
--> statement-breakpoint
CREATE TRIGGER stripe_expired_invoice_resolution_no_update BEFORE UPDATE ON stripe_sandbox_expired_invoice_resolutions
BEGIN SELECT RAISE(ABORT,'invoice resolution is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_expired_invoice_resolution_no_delete BEFORE DELETE ON stripe_sandbox_expired_invoice_resolutions
BEGIN SELECT RAISE(ABORT,'invoice resolution is immutable'); END;
