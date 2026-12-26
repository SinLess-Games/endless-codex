CREATE TABLE `stripe_sandbox_checkout_intents` (
  `session_id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `kind` text NOT NULL,
  `usd_cents` integer NOT NULL,
  `created_at` integer NOT NULL,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE restrict,
  CONSTRAINT `stripe_checkout_kind` CHECK(`kind` IN ('credits','shards','lifetime','monthly','annual')),
  CONSTRAINT `stripe_checkout_amount` CHECK(`usd_cents` > 0)
);
--> statement-breakpoint
CREATE INDEX `stripe_sandbox_checkout_user_idx` ON `stripe_sandbox_checkout_intents` (`user_id`);
--> statement-breakpoint
CREATE TRIGGER stripe_sandbox_checkout_no_update BEFORE UPDATE ON stripe_sandbox_checkout_intents
BEGIN SELECT RAISE(ABORT,'stripe checkout intent is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_sandbox_checkout_no_delete BEFORE DELETE ON stripe_sandbox_checkout_intents
BEGIN SELECT RAISE(ABORT,'stripe checkout intent is immutable'); END;
