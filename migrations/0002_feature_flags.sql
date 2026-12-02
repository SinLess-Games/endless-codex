CREATE TABLE `feature_flag_changes` (
	`key` text NOT NULL,
	`revision` integer NOT NULL,
	`enabled` integer NOT NULL,
	`actor_id` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`key`, `revision`),
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "feature_flag_revision_positive" CHECK("feature_flag_changes"."revision" > 0 AND "feature_flag_changes"."revision" <= 2147483647),
	CONSTRAINT "feature_flag_enabled_boolean" CHECK("feature_flag_changes"."enabled" IN (0, 1)),
	CONSTRAINT "feature_flag_reason_length" CHECK(length(trim("feature_flag_changes"."reason")) BETWEEN 1 AND 500)
);
