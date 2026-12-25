CREATE TABLE `ha_link` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`element_id` text NOT NULL,
	`module_id` integer,
	`entity_id` text NOT NULL,
	`registry_id` text,
	`role` text NOT NULL,
	FOREIGN KEY (`element_id`) REFERENCES `element`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`module_id`) REFERENCES `plate_module`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ha_link_element_control` ON `ha_link` (`element_id`) WHERE "ha_link"."role" = 'control' and "ha_link"."module_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `ha_link_module_control` ON `ha_link` (`module_id`) WHERE "ha_link"."role" = 'control';--> statement-breakpoint
CREATE UNIQUE INDEX `ha_link_element_entity` ON `ha_link` (`element_id`,`entity_id`) WHERE "ha_link"."module_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `ha_link_module_entity` ON `ha_link` (`module_id`,`entity_id`);--> statement-breakpoint
ALTER TABLE `level` ADD `ha_floor_id` text;--> statement-breakpoint
ALTER TABLE `space` ADD `ha_area_id` text;