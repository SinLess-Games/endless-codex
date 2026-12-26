CREATE TABLE `staff_authorization_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`subject_id` text NOT NULL,
	`previous_role` text,
	`next_role` text,
	`recorded_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	CONSTRAINT "staff_authz_no_self_change" CHECK("staff_authorization_audit"."actor_id" <> "staff_authorization_audit"."subject_id"),
	CONSTRAINT "staff_authz_actual_change" CHECK("staff_authorization_audit"."previous_role" IS NOT "staff_authorization_audit"."next_role"),
	CONSTRAINT "staff_authz_no_owner_change" CHECK(coalesce("staff_authorization_audit"."previous_role", '') <> 'owner' AND coalesce("staff_authorization_audit"."next_role", '') <> 'owner')
);
--> statement-breakpoint
CREATE INDEX `staff_authorization_audit_recorded_idx` ON `staff_authorization_audit` (`recorded_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `staff_role_single_active_owner_idx` ON `staff_role_assignments` (`role`) WHERE "staff_role_assignments"."role" = 'owner' AND "staff_role_assignments"."revoked_at" IS NULL;