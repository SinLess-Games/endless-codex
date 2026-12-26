-- One immutable verified invoice decision; a trigger applies the entitlement
-- in the same SQLite transaction. Older invoices cannot shorten paid access.
CREATE TABLE stripe_sandbox_invoice_transitions (
 invoice_id text PRIMARY KEY NOT NULL,
 subscription_id text NOT NULL,
 user_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('paid','failed')),
 period_start integer NOT NULL CHECK(period_start>0),
 period_end integer NOT NULL CHECK(period_end>period_start),
 processed_at integer NOT NULL CHECK(processed_at>0),
 FOREIGN KEY(subscription_id) REFERENCES stripe_sandbox_subscription_ownership(subscription_id) ON DELETE RESTRICT,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE TRIGGER stripe_invoice_transition_no_update BEFORE UPDATE ON stripe_sandbox_invoice_transitions BEGIN SELECT RAISE(ABORT,'invoice transition immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_invoice_transition_no_delete BEFORE DELETE ON stripe_sandbox_invoice_transitions BEGIN SELECT RAISE(ABORT,'invoice transition immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_invoice_transition_apply AFTER INSERT ON stripe_sandbox_invoice_transitions BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM stripe_sandbox_subscription_ownership o WHERE o.subscription_id=NEW.subscription_id AND o.user_id=NEW.user_id) THEN RAISE(ABORT,'invoice owner mismatch') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM billing_entitlements e WHERE e.user_id=NEW.user_id AND e.plan='lifetime') THEN RAISE(ABORT,'lifetime entitlement protected') END;
 -- Prevent another subscription from replacing an existing recurring owner.
 SELECT CASE WHEN EXISTS(SELECT 1 FROM billing_entitlements e WHERE e.user_id=NEW.user_id AND e.plan IN ('monthly','annual') AND NOT EXISTS(SELECT 1 FROM stripe_sandbox_invoice_transitions t WHERE t.user_id=NEW.user_id AND t.subscription_id=NEW.subscription_id AND t.invoice_id<>NEW.invoice_id) AND EXISTS(SELECT 1 FROM stripe_sandbox_invoice_transitions t WHERE t.user_id=NEW.user_id AND t.subscription_id<>NEW.subscription_id)) THEN RAISE(ABORT,'subscription ownership switch requires explicit transition') END;
 -- Paid invoices may advance the period, never roll it backwards. Recovery
 -- must be separately handled so missed recurring grants are not lost.
 SELECT CASE WHEN NEW.kind='paid' AND EXISTS(SELECT 1 FROM billing_entitlements e WHERE e.user_id=NEW.user_id AND e.grace_until IS NOT NULL AND e.paid_until<NEW.period_end) THEN RAISE(ABORT,'recovery requires settlement') END;
 INSERT INTO billing_entitlements(user_id,plan,paid_until,grace_until,updated_at)
 SELECT NEW.user_id,o.plan,NEW.period_end,NULL,NEW.processed_at
 FROM stripe_sandbox_subscription_ownership o WHERE o.subscription_id=NEW.subscription_id AND NEW.kind='paid'
 ON CONFLICT(user_id) DO UPDATE SET plan=excluded.plan,paid_until=excluded.paid_until,grace_until=NULL,updated_at=excluded.updated_at
 WHERE billing_entitlements.plan IN ('free',excluded.plan) AND (billing_entitlements.paid_until IS NULL OR billing_entitlements.paid_until<excluded.paid_until);
 UPDATE billing_entitlements SET grace_until=paid_until+604800000,updated_at=NEW.processed_at
 WHERE NEW.kind='failed' AND user_id=NEW.user_id AND plan IN ('monthly','annual') AND paid_until=NEW.period_start AND grace_until IS NULL AND NEW.processed_at>=updated_at;
END;
