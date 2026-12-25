CREATE TABLE `change` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`kind` text NOT NULL,
	`element_id` text NOT NULL,
	`before` text NOT NULL,
	`after` text NOT NULL,
	`undone_at` integer,
	FOREIGN KEY (`element_id`) REFERENCES `element`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `property` (
	`element_id` text NOT NULL,
	`position` integer NOT NULL,
	`group` text NOT NULL,
	`name` text NOT NULL,
	`value` text NOT NULL,
	PRIMARY KEY(`element_id`, `position`),
	FOREIGN KEY (`element_id`) REFERENCES `element`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `element` ADD `drawn` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
UPDATE `element` SET `drawn` = (SELECT json_group_array(`kind`) FROM (SELECT `kind` FROM `plate_module` WHERE `element_id` = `element`.`id` ORDER BY `position`));
