ALTER TABLE `campaign_authorization_audit` ADD `legal_hold` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `campaign_disputes` ADD `legal_hold` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `campaign_membership_events` ADD `legal_hold` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `staff_authorization_audit` ADD `legal_hold` integer DEFAULT false NOT NULL;