-- Phase 2.7: foundational player and catalog schema.
-- Intentionally no seed data. Apply locally with an explicitly configured D1 binding.
-- Timestamps are Unix milliseconds; IDs are application-assigned opaque strings.

CREATE TABLE `users` (
  `id` text PRIMARY KEY NOT NULL,
  `display_name` text NOT NULL,
  `created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);

CREATE TABLE `campaigns` (
  `id` text PRIMARY KEY NOT NULL,
  `owner_id` text NOT NULL,
  `name` text NOT NULL,
  `created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `deleted_at` integer,
  FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
CREATE INDEX `campaigns_owner_id_idx` ON `campaigns` (`owner_id`);

CREATE TABLE `campaign_members` (
  `campaign_id` text NOT NULL,
  `user_id` text NOT NULL,
  `joined_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  PRIMARY KEY (`campaign_id`, `user_id`),
  FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE restrict,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
CREATE INDEX `campaign_members_user_id_idx` ON `campaign_members` (`user_id`);

CREATE TABLE `characters` (
  `id` text PRIMARY KEY NOT NULL,
  `campaign_id` text NOT NULL,
  `owner_id` text NOT NULL,
  `name` text NOT NULL,
  `created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `deleted_at` integer,
  FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE restrict,
  FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
CREATE INDEX `characters_campaign_id_idx` ON `characters` (`campaign_id`);
CREATE INDEX `characters_owner_id_idx` ON `characters` (`owner_id`);
CREATE INDEX `characters_campaign_deleted_idx` ON `characters` (`campaign_id`, `deleted_at`);

CREATE TABLE `items` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `description` text,
  `created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
CREATE UNIQUE INDEX `items_name_unique_idx` ON `items` (`name`);

CREATE TABLE `character_inventory` (
  `id` text PRIMARY KEY NOT NULL,
  `character_id` text NOT NULL,
  `item_id` text NOT NULL,
  `quantity` integer DEFAULT 1 NOT NULL,
  `created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE restrict,
  FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE restrict,
  CONSTRAINT `character_inventory_quantity_positive` CHECK (`quantity` > 0)
);
CREATE INDEX `character_inventory_character_idx` ON `character_inventory` (`character_id`);
CREATE INDEX `character_inventory_item_idx` ON `character_inventory` (`item_id`);
