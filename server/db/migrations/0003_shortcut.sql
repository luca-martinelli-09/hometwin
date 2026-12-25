CREATE TABLE `shortcut` (
	`position` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`space_id` text,
	`element_id` text,
	`module_id` integer,
	`entity_id` text,
	`registry_id` text,
	`name` text,
	`icon` text,
	`shape` text,
	FOREIGN KEY (`space_id`) REFERENCES `space`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`element_id`) REFERENCES `element`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`module_id`) REFERENCES `plate_module`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "shortcut_kind" CHECK(("shortcut"."kind" = 'space') = ("shortcut"."space_id" is not null) and ("shortcut"."kind" = 'element') = ("shortcut"."element_id" is not null) and ("shortcut"."kind" = 'scene') = ("shortcut"."entity_id" is not null) and ("shortcut"."module_id" is null or "shortcut"."kind" = 'element') and ("shortcut"."registry_id" is null or "shortcut"."kind" = 'scene'))
);
