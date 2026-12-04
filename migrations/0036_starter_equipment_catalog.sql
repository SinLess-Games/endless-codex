CREATE TABLE `ruleset_catalog_item_sources` (
	`system` text NOT NULL,
	`ruleset_version` integer NOT NULL,
	`item_id` text NOT NULL,
	`source_key` text NOT NULL,
	PRIMARY KEY(`system`, `ruleset_version`, `item_id`),
	FOREIGN KEY (`system`,`ruleset_version`,`item_id`) REFERENCES `ruleset_catalog_items`(`system`,`ruleset_version`,`item_id`) ON UPDATE no action ON DELETE cascade
);

--> statement-breakpoint
INSERT INTO items(id,name) VALUES
('dnd35-starter-backpack','Backpack'),
('dnd35-starter-bedroll','Bedroll'),
('dnd35-starter-chalk','Chalk'),
('dnd35-starter-rope','Rope'),
('pf2remaster-starter-backpack','Backpack'),
('pf2remaster-starter-bedroll','Bedroll'),
('pf2remaster-starter-chalk','Chalk'),
('pf2remaster-starter-rope','Rope');
--> statement-breakpoint
INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES
('dnd-3.5',1,'dnd35-starter-backpack'),
('dnd-3.5',1,'dnd35-starter-bedroll'),
('dnd-3.5',1,'dnd35-starter-chalk'),
('dnd-3.5',1,'dnd35-starter-rope'),
('pathfinder-2e-remaster',1,'pf2remaster-starter-backpack'),
('pathfinder-2e-remaster',1,'pf2remaster-starter-bedroll'),
('pathfinder-2e-remaster',1,'pf2remaster-starter-chalk'),
('pathfinder-2e-remaster',1,'pf2remaster-starter-rope');
--> statement-breakpoint
INSERT INTO ruleset_catalog_item_sources(system,ruleset_version,item_id,source_key) VALUES
('dnd-3.5',1,'dnd35-starter-backpack','endless-codex-generic-equipment-v1'),
('dnd-3.5',1,'dnd35-starter-bedroll','endless-codex-generic-equipment-v1'),
('dnd-3.5',1,'dnd35-starter-chalk','endless-codex-generic-equipment-v1'),
('dnd-3.5',1,'dnd35-starter-rope','endless-codex-generic-equipment-v1'),
('pathfinder-2e-remaster',1,'pf2remaster-starter-backpack','endless-codex-generic-equipment-v1'),
('pathfinder-2e-remaster',1,'pf2remaster-starter-bedroll','endless-codex-generic-equipment-v1'),
('pathfinder-2e-remaster',1,'pf2remaster-starter-chalk','endless-codex-generic-equipment-v1'),
('pathfinder-2e-remaster',1,'pf2remaster-starter-rope','endless-codex-generic-equipment-v1');
