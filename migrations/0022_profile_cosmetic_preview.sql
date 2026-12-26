CREATE TABLE `profile_cosmetic_preview_credits` (
	`user_id` text PRIMARY KEY NOT NULL,
	`balance` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "profile_cosmetic_preview_nonnegative" CHECK("profile_cosmetic_preview_credits"."balance" >= 0)
);
--> statement-breakpoint
CREATE TABLE `profile_cosmetic_preview_purchases` (
	`user_id` text NOT NULL,
	`cosmetic_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`cost` integer NOT NULL,
	PRIMARY KEY(`user_id`, `cosmetic_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "profile_cosmetic_preview_cost_positive" CHECK("profile_cosmetic_preview_purchases"."cost" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_cosmetic_preview_operation_unique` ON `profile_cosmetic_preview_purchases` (`operation_id`);