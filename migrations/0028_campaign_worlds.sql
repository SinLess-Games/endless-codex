CREATE TABLE `campaign_worlds` (
	`campaign_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`premise` text NOT NULL,
	`starting_location` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_world_name_length" CHECK(length(trim("campaign_worlds"."name")) BETWEEN 1 AND 100),
	CONSTRAINT "campaign_world_text_bounds" CHECK(length("campaign_worlds"."premise") <= 2000 AND length("campaign_worlds"."starting_location") <= 160),
	CONSTRAINT "campaign_world_revision" CHECK("campaign_worlds"."revision" BETWEEN 1 AND 2147483647)
);
