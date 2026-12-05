-- Immutable sandbox subscription ownership, established only from a server-recorded
-- Checkout intent and a separately retrieved Stripe Checkout Session.
CREATE TABLE stripe_sandbox_subscription_ownership (
  subscription_id text PRIMARY KEY NOT NULL,
  customer_id text NOT NULL,
  checkout_session_id text NOT NULL UNIQUE,
  user_id text NOT NULL,
  plan text NOT NULL CHECK(plan IN ('monthly','annual')),
  usd_cents integer NOT NULL CHECK(usd_cents IN (999,9999)),
  created_at integer NOT NULL CHECK(created_at>0),
  FOREIGN KEY(checkout_session_id) REFERENCES stripe_sandbox_checkout_intents(session_id) ON DELETE RESTRICT,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CHECK((plan='monthly' AND usd_cents=999) OR (plan='annual' AND usd_cents=9999))
);
--> statement-breakpoint
CREATE UNIQUE INDEX stripe_sandbox_subscription_customer_idx ON stripe_sandbox_subscription_ownership(customer_id,subscription_id);
--> statement-breakpoint
CREATE TRIGGER stripe_sandbox_subscription_ownership_no_update BEFORE UPDATE ON stripe_sandbox_subscription_ownership BEGIN SELECT RAISE(ABORT,'stripe subscription ownership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_sandbox_subscription_ownership_no_delete BEFORE DELETE ON stripe_sandbox_subscription_ownership BEGIN SELECT RAISE(ABORT,'stripe subscription ownership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_sandbox_subscription_ownership_guard BEFORE INSERT ON stripe_sandbox_subscription_ownership BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM stripe_sandbox_checkout_intents c WHERE c.session_id=NEW.checkout_session_id AND c.user_id=NEW.user_id AND c.kind=NEW.plan AND c.usd_cents=NEW.usd_cents) THEN RAISE(ABORT,'subscription checkout ownership mismatch') END;
END;
