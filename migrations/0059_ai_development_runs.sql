CREATE TABLE `ai_development_runs` (
	`campaign_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`request_hash` text NOT NULL,
	`state` text NOT NULL,
	`input_tokens` integer,
	`output_tokens` integer,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `operation_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ai_development_receipt" CHECK(length("ai_development_runs"."request_hash")=64 AND "ai_development_runs"."state" IN ('started','completed','failed') AND ("ai_development_runs"."input_tokens" IS NULL OR "ai_development_runs"."input_tokens">=0) AND ("ai_development_runs"."output_tokens" IS NULL OR "ai_development_runs"."output_tokens">=0))
);
--> statement-breakpoint
CREATE INDEX `ai_development_day` ON `ai_development_runs` (`day`);