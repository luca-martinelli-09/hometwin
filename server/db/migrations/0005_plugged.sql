PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_shortcut` (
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
	CONSTRAINT "shortcut_kind" CHECK(("__new_shortcut"."kind" = 'space') = ("__new_shortcut"."space_id" is not null) and ("__new_shortcut"."kind" = 'element') = ("__new_shortcut"."element_id" is not null) and ("__new_shortcut"."kind" <> 'scene' or "__new_shortcut"."entity_id" is not null) and ("__new_shortcut"."kind" <> 'space' or "__new_shortcut"."entity_id" is null) and ("__new_shortcut"."module_id" is null or "__new_shortcut"."kind" = 'element') and ("__new_shortcut"."registry_id" is null or "__new_shortcut"."entity_id" is not null))
);
--> statement-breakpoint
INSERT INTO `__new_shortcut`("position", "kind", "space_id", "element_id", "module_id", "entity_id", "registry_id", "name", "icon", "shape") SELECT "position", "kind", "space_id", "element_id", "module_id", "entity_id", "registry_id", "name", "icon", "shape" FROM `shortcut`;--> statement-breakpoint
DROP TABLE `shortcut`;--> statement-breakpoint
ALTER TABLE `__new_shortcut` RENAME TO `shortcut`;--> statement-breakpoint
PRAGMA foreign_keys=ON;