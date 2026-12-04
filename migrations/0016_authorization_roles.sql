CREATE TABLE `campaign_assistant_grants` (
	`campaign_id` text NOT NULL,
	`user_id` text NOT NULL,
	`permission` text NOT NULL,
	`granted_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`campaign_id`, `user_id`, `permission`),
	FOREIGN KEY (`campaign_id`,`user_id`) REFERENCES `campaign_assistant_roles`(`campaign_id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_assistant_permission_known" CHECK("campaign_assistant_grants"."permission" IN ('combat','story','npcs','world','inventory','rewards','quests','invite-members','remove-members'))
);
--> statement-breakpoint
CREATE TABLE `campaign_assistant_roles` (
	`campaign_id` text NOT NULL,
	`user_id` text NOT NULL,
	`appointed_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`campaign_id`, `user_id`),
	FOREIGN KEY (`campaign_id`,`user_id`) REFERENCES `campaign_members`(`campaign_id`,`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `staff_role_assignments` (
	`user_id` text PRIMARY KEY NOT NULL,
	`role` text NOT NULL,
	`granted_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "staff_role_known" CHECK("staff_role_assignments"."role" IN ('owner','administrator','developer','finance','moderator','support')),
	CONSTRAINT "staff_role_revocation_order" CHECK("staff_role_assignments"."revoked_at" IS NULL OR "staff_role_assignments"."revoked_at" >= "staff_role_assignments"."granted_at")
);
