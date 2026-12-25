CREATE TABLE `element` (
	`id` text PRIMARY KEY NOT NULL,
	`guid` text NOT NULL,
	`product_type_id` text NOT NULL,
	`space_id` text,
	`name` text NOT NULL,
	`note` text NOT NULL,
	`source` text NOT NULL,
	`origin` text NOT NULL,
	`width` real,
	`depth` real,
	`height` real,
	`supported_by` text,
	`lumen` real,
	`kelvin` real,
	`color` text,
	`tunable` integer,
	`species` text,
	`plant_seed` real,
	`plant_trunk` real,
	`position` integer NOT NULL,
	`removed_at` integer,
	`removed_by` text,
	FOREIGN KEY (`product_type_id`) REFERENCES `product_type`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`space_id`) REFERENCES `space`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`supported_by`) REFERENCES `element`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "element_removed" CHECK(("element"."removed_at" is null) = ("element"."removed_by" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `element_guid_unique` ON `element` (`guid`);--> statement-breakpoint
CREATE INDEX `element_space` ON `element` (`space_id`);--> statement-breakpoint
CREATE TABLE `key_control` (
	`module_id` integer NOT NULL,
	`light_id` text NOT NULL,
	PRIMARY KEY(`module_id`, `light_id`),
	FOREIGN KEY (`module_id`) REFERENCES `plate_module`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`light_id`) REFERENCES `element`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `key_control_light` ON `key_control` (`light_id`);--> statement-breakpoint
CREATE TABLE `level` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`z` real NOT NULL
);
--> statement-breakpoint
CREATE TABLE `model_import` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version` text NOT NULL,
	`name` text NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`y_axis_azimuth` real NOT NULL,
	`imported_at` integer NOT NULL,
	`summary` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `placement` (
	`element_id` text NOT NULL,
	`origin` text NOT NULL,
	`wall_id` text,
	`s` real,
	`offset` real,
	`x` real,
	`y` real,
	`rotation` real,
	`z` real NOT NULL,
	PRIMARY KEY(`element_id`, `origin`),
	FOREIGN KEY (`element_id`) REFERENCES `element`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`wall_id`) REFERENCES `wall`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "placement_kind" CHECK(("placement"."wall_id" is not null and "placement"."s" is not null and "placement"."offset" is not null and "placement"."x" is null and "placement"."y" is null and "placement"."rotation" is null)
    or ("placement"."wall_id" is null and "placement"."s" is null and "placement"."offset" is null and "placement"."x" is not null and "placement"."y" is not null and "placement"."rotation" is not null))
);
--> statement-breakpoint
CREATE INDEX `placement_wall` ON `placement` (`wall_id`);--> statement-breakpoint
CREATE TABLE `plate_module` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`element_id` text NOT NULL,
	`position` integer NOT NULL,
	`kind` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`key_kind` text,
	`function` text DEFAULT '' NOT NULL,
	`confirmed` integer,
	FOREIGN KEY (`element_id`) REFERENCES `element`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "plate_module_key" CHECK(("plate_module"."kind" = 'key') = ("plate_module"."key_kind" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plate_module_position` ON `plate_module` (`element_id`,`position`);--> statement-breakpoint
CREATE TABLE `product_type` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`ifc_class` text NOT NULL,
	`ifc_type` text NOT NULL,
	`movable` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `space` (
	`id` text PRIMARY KEY NOT NULL,
	`guid` text NOT NULL,
	`level_id` integer NOT NULL,
	`storey` text NOT NULL,
	`name` text NOT NULL,
	`z` real NOT NULL,
	`height` real NOT NULL,
	`area` real NOT NULL,
	`outline` text NOT NULL,
	`source` text NOT NULL,
	`note` text NOT NULL,
	`position` integer NOT NULL,
	`removed_at` integer,
	FOREIGN KEY (`level_id`) REFERENCES `level`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `space_guid_unique` ON `space` (`guid`);--> statement-breakpoint
CREATE TABLE `wall` (
	`id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`name` text NOT NULL,
	`x0` real NOT NULL,
	`y0` real NOT NULL,
	`x1` real NOT NULL,
	`y1` real NOT NULL,
	`curved` integer NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `space`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `wall_space` ON `wall` (`space_id`);