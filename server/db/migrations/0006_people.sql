CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`share` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `account_device` (
	`account_id` text NOT NULL,
	`entity_id` text NOT NULL,
	`registry_id` text,
	PRIMARY KEY(`account_id`, `entity_id`)
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`admin` integer NOT NULL,
	`app` text NOT NULL,
	`token` blob NOT NULL,
	`checked_at` integer NOT NULL
);
