CREATE TABLE `d20_catalog_entities` (
	`system` text NOT NULL,
	`ruleset_version` integer NOT NULL,
	`sheet_version` integer NOT NULL,
	`kind` text NOT NULL,
	`entity_id` text NOT NULL,
	`revision` integer NOT NULL,
	`fingerprint` text NOT NULL,
	`document` text NOT NULL,
	PRIMARY KEY(`system`, `ruleset_version`, `sheet_version`, `kind`, `entity_id`, `revision`),
	CONSTRAINT "d20_catalog_version_positive" CHECK("d20_catalog_entities"."ruleset_version">0 AND "d20_catalog_entities"."sheet_version">0 AND "d20_catalog_entities"."revision">0),
	CONSTRAINT "d20_catalog_public_only" CHECK(json_valid("d20_catalog_entities"."document") AND json_extract("d20_catalog_entities"."document",'$.metadata.visibility') IS 'catalog' AND "d20_catalog_entities"."kind"<>'character-sheet'),
	CONSTRAINT "d20_catalog_document_bound" CHECK(length("d20_catalog_entities"."document")<=48000 AND length("d20_catalog_entities"."fingerprint")=64 AND "d20_catalog_entities"."fingerprint" NOT GLOB '*[^0-9a-f]*')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `d20_catalog_fingerprint` ON `d20_catalog_entities` (`fingerprint`);