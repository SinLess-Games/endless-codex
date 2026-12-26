-- Sandbox-only review evidence for verified payments that cannot grant access.
-- No updates to entitlement, balances, rewards, refunds, or Stripe are made.
CREATE TABLE stripe_sandbox_expired_invoice_reviews (
 invoice_id TEXT PRIMARY KEY NOT NULL,
 subscription_id TEXT NOT NULL REFERENCES stripe_sandbox_subscription_ownership(subscription_id) ON DELETE RESTRICT,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 account_id TEXT NOT NULL,
 payment_intent_id TEXT NOT NULL,
 plan TEXT NOT NULL CHECK(plan IN ('monthly','annual')),
 usd_cents INTEGER NOT NULL CHECK((plan='monthly' AND usd_cents=999) OR (plan='annual' AND usd_cents=9999)),
 period_start INTEGER NOT NULL CHECK(period_start>0),
 period_end INTEGER NOT NULL CHECK(period_end>period_start),
 paid_at INTEGER NOT NULL CHECK(paid_at>0),
 observed_at INTEGER NOT NULL CHECK(observed_at>=period_end AND observed_at>=paid_at),
 reason TEXT NOT NULL DEFAULT 'billing_period_expired' CHECK(reason='billing_period_expired')
);
--> statement-breakpoint
CREATE INDEX stripe_expired_invoice_review_queue
 ON stripe_sandbox_expired_invoice_reviews(observed_at,invoice_id);
--> statement-breakpoint
CREATE TRIGGER stripe_expired_invoice_review_owner BEFORE INSERT ON stripe_sandbox_expired_invoice_reviews
BEGIN
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM stripe_sandbox_subscription_ownership
  WHERE subscription_id=NEW.subscription_id AND user_id=NEW.user_id
    AND plan=NEW.plan AND usd_cents=NEW.usd_cents
 ) THEN RAISE(ABORT,'expired invoice ownership mismatch') END;
END;
--> statement-breakpoint
CREATE TRIGGER stripe_expired_invoice_review_no_update BEFORE UPDATE ON stripe_sandbox_expired_invoice_reviews
BEGIN SELECT RAISE(ABORT,'expired invoice review is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_expired_invoice_review_no_delete BEFORE DELETE ON stripe_sandbox_expired_invoice_reviews
BEGIN SELECT RAISE(ABORT,'expired invoice review is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_paid_invoice_not_queued BEFORE INSERT ON stripe_sandbox_invoice_transitions
WHEN NEW.kind='paid' AND EXISTS(SELECT 1 FROM stripe_sandbox_expired_invoice_reviews WHERE invoice_id=NEW.invoice_id)
BEGIN SELECT RAISE(ABORT,'invoice awaiting review'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_grace_invoice_not_queued BEFORE INSERT ON billing_recoveries
WHEN substr(NEW.event_id,1,15)='stripe-invoice:'
 AND EXISTS(SELECT 1 FROM stripe_sandbox_expired_invoice_reviews WHERE invoice_id=substr(NEW.event_id,16))
BEGIN SELECT RAISE(ABORT,'invoice awaiting review'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_late_invoice_not_queued BEFORE INSERT ON stripe_sandbox_late_invoice_reactivations
WHEN EXISTS(SELECT 1 FROM stripe_sandbox_expired_invoice_reviews WHERE invoice_id=NEW.invoice_id)
BEGIN SELECT RAISE(ABORT,'invoice awaiting review'); END;
