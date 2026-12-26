-- Reviewed Drizzle table and index definitions; additional immutable-audit triggers below.
CREATE TABLE `billing_adjustment_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`requester_id` text NOT NULL,
	`currency` text NOT NULL,
	`amount` integer NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`reviewer_id` text,
	`reviewed_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `billing_wallets`(`user_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`requester_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reviewer_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_adjustment_request_currency" CHECK("billing_adjustment_requests"."currency" IN ('aiCredits','astralShards')),
	CONSTRAINT "billing_adjustment_request_amount" CHECK("billing_adjustment_requests"."amount"<>0),
	CONSTRAINT "billing_adjustment_request_reason" CHECK(length(trim("billing_adjustment_requests"."reason")) BETWEEN 1 AND 500),
	CONSTRAINT "billing_adjustment_request_expiration" CHECK("billing_adjustment_requests"."requester_id"<>"billing_adjustment_requests"."user_id" AND "billing_adjustment_requests"."expires_at"="billing_adjustment_requests"."created_at"+86400000),
	CONSTRAINT "billing_adjustment_request_review" CHECK(("billing_adjustment_requests"."status"='pending' AND "billing_adjustment_requests"."reviewer_id" IS NULL AND "billing_adjustment_requests"."reviewed_at" IS NULL) OR ("billing_adjustment_requests"."status" IN ('approved','rejected') AND "billing_adjustment_requests"."reviewer_id" IS NOT NULL AND "billing_adjustment_requests"."reviewed_at" IS NOT NULL AND "billing_adjustment_requests"."reviewer_id"<>"billing_adjustment_requests"."requester_id" AND "billing_adjustment_requests"."reviewer_id"<>"billing_adjustment_requests"."user_id"))
);
--> statement-breakpoint
CREATE INDEX `billing_adjustment_requests_pending_idx` ON `billing_adjustment_requests` (`status`,`expires_at`);
--> statement-breakpoint
CREATE TRIGGER billing_adjustment_request_no_delete BEFORE DELETE ON billing_adjustment_requests
BEGIN SELECT RAISE(ABORT,'approval request is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_adjustment_request_no_rewrite BEFORE UPDATE ON billing_adjustment_requests
WHEN OLD.status<>'pending' OR NEW.id<>OLD.id OR NEW.user_id<>OLD.user_id
 OR NEW.requester_id<>OLD.requester_id OR NEW.currency<>OLD.currency
 OR NEW.amount<>OLD.amount OR NEW.reason<>OLD.reason
 OR NEW.created_at<>OLD.created_at OR NEW.expires_at<>OLD.expires_at
 OR NEW.status='pending' OR NEW.reviewed_at<OLD.created_at
BEGIN SELECT RAISE(ABORT,'approval request is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_adjustment_request_apply AFTER UPDATE OF status ON billing_adjustment_requests
WHEN NEW.status='approved'
BEGIN
  SELECT CASE WHEN NEW.reviewed_at>=NEW.expires_at THEN RAISE(ABORT,'approval expired') END;
  INSERT INTO billing_adjustments
    (id,user_id,actor_id,approver_id,currency,amount,reason,status,created_at,applied_at)
  VALUES (NEW.id,NEW.user_id,NEW.requester_id,NEW.reviewer_id,NEW.currency,NEW.amount,NEW.reason,'applied',NEW.reviewed_at,NEW.reviewed_at);
END;
