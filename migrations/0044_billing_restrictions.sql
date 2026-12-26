CREATE TABLE `billing_restriction_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`restricted` integer NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `billing_wallets`(`user_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "billing_restriction_values" CHECK("billing_restriction_audit"."restricted" IN (0,1) AND length(trim("billing_restriction_audit"."reason")) BETWEEN 1 AND 500)
);
--> statement-breakpoint
CREATE INDEX `billing_restriction_user_idx` ON `billing_restriction_audit` (`user_id`,`created_at`);
--> statement-breakpoint
CREATE TRIGGER billing_restriction_no_update BEFORE UPDATE ON billing_restriction_audit
BEGIN SELECT RAISE(ABORT,'restriction audit is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_restriction_no_delete BEFORE DELETE ON billing_restriction_audit
BEGIN SELECT RAISE(ABORT,'restriction audit is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER billing_apply_restriction AFTER INSERT ON billing_restriction_audit
BEGIN
  UPDATE billing_wallets SET restricted=NEW.restricted
    WHERE user_id=NEW.user_id AND restricted<>NEW.restricted;
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'restriction state unchanged') END;
END;
