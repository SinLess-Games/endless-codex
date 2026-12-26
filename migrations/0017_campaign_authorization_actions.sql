CREATE TABLE `campaign_authorization_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`subject_id` text,
	`kind` text NOT NULL,
	`detail` text,
	`recorded_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "campaign_authorization_audit_kind" CHECK("campaign_authorization_audit"."kind" IN ('set-assistant','remove-assistant','save-role','delete-role','set-custom','remove-custom','offer-transfer','cancel-transfer','accept-transfer'))
);
--> statement-breakpoint
CREATE INDEX `campaign_authorization_audit_scope_idx` ON `campaign_authorization_audit` (`campaign_id`,`recorded_at`);--> statement-breakpoint
CREATE INDEX `campaign_authorization_audit_subject_idx` ON `campaign_authorization_audit` (`campaign_id`,`subject_id`,`recorded_at`);--> statement-breakpoint
CREATE TABLE `campaign_custom_assignments` (
	`campaign_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role_id` text NOT NULL,
	PRIMARY KEY(`campaign_id`, `user_id`),
	FOREIGN KEY (`campaign_id`,`user_id`) REFERENCES `campaign_members`(`campaign_id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`campaign_id`,`role_id`) REFERENCES `campaign_custom_roles`(`campaign_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `campaign_custom_roles` (
	`campaign_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`permissions` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "campaign_custom_permissions_known" CHECK(typeof("campaign_custom_roles"."permissions") = 'integer' AND "campaign_custom_roles"."permissions" BETWEEN 0 AND 511)
);
--> statement-breakpoint
CREATE TABLE `campaign_ownership_offers` (
	`campaign_id` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`from_user_id` text NOT NULL,
	`target_user_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`campaign_id`,`from_user_id`) REFERENCES `campaign_members`(`campaign_id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`campaign_id`,`target_user_id`) REFERENCES `campaign_members`(`campaign_id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_transfer_distinct_members" CHECK("campaign_ownership_offers"."from_user_id" <> "campaign_ownership_offers"."target_user_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_ownership_offers_id_unique` ON `campaign_ownership_offers` (`id`);