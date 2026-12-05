CREATE TABLE `stripe_sandbox_events` (
  `event_id` text PRIMARY KEY NOT NULL,
  `event_type` text NOT NULL,
  `object_id` text NOT NULL,
  `digest` text NOT NULL,
  `created_at` integer NOT NULL,
  CONSTRAINT "stripe_sandbox_event_digest" CHECK(length(`digest`)=64)
);
--> statement-breakpoint
CREATE TRIGGER stripe_sandbox_event_no_update BEFORE UPDATE ON stripe_sandbox_events
BEGIN SELECT RAISE(ABORT,'stripe sandbox event is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stripe_sandbox_event_no_delete BEFORE DELETE ON stripe_sandbox_events
BEGIN SELECT RAISE(ABORT,'stripe sandbox event is immutable'); END;
