-- A verified recurring invoice may reactivate only the unpaid remainder of
-- its own period once grace has expired. No historical grant or wallet writes.
CREATE TABLE stripe_sandbox_late_invoice_reactivations (
 invoice_id TEXT PRIMARY KEY NOT NULL,
 subscription_id TEXT NOT NULL REFERENCES stripe_sandbox_subscription_ownership(subscription_id) ON DELETE RESTRICT,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 plan TEXT NOT NULL CHECK(plan IN ('monthly','annual')),
 period_start INTEGER NOT NULL CHECK(period_start>0),
 period_end INTEGER NOT NULL CHECK(period_end>period_start),
 grace_until INTEGER NOT NULL CHECK(grace_until=period_start+604800000),
 paid_at INTEGER NOT NULL CHECK(paid_at>=grace_until AND paid_at<period_end),
 observed_at INTEGER NOT NULL CHECK(observed_at>=paid_at AND observed_at<period_end),
 UNIQUE(subscription_id,period_start)
);
--> statement-breakpoint
CREATE TRIGGER stripe_late_invoice_no_update BEFORE UPDATE ON stripe_sandbox_late_invoice_reactivations
BEGIN SELECT RAISE(ABORT,'late invoice reactivation is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_late_invoice_no_delete BEFORE DELETE ON stripe_sandbox_late_invoice_reactivations
BEGIN SELECT RAISE(ABORT,'late invoice reactivation is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_late_invoice_apply AFTER INSERT ON stripe_sandbox_late_invoice_reactivations
BEGIN
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM stripe_sandbox_subscription_ownership
  WHERE subscription_id=NEW.subscription_id AND user_id=NEW.user_id AND plan=NEW.plan
 ) OR NOT EXISTS(
  SELECT 1 FROM stripe_sandbox_invoice_transitions
  WHERE subscription_id=NEW.subscription_id AND user_id=NEW.user_id AND kind='failed'
    AND period_start=NEW.period_start AND period_end=NEW.period_end
 ) THEN RAISE(ABORT,'late invoice ownership does not match failed renewal') END;
 UPDATE billing_entitlements SET paid_until=NEW.period_end,grace_until=NULL,updated_at=NEW.observed_at
 WHERE user_id=NEW.user_id AND plan=NEW.plan
   AND paid_until=NEW.period_start AND grace_until=NEW.grace_until AND updated_at<=NEW.paid_at;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'late invoice entitlement changed') END;
END;
