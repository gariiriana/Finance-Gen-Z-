CREATE TABLE `cron_state` (
	`name` text PRIMARY KEY NOT NULL,
	`cursor` text,
	`updated_at` integer
);
--> statement-breakpoint
CREATE TABLE `handle_reservations` (
	`handle` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`released_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `partner_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`other_user` text,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_pe_user` ON `partner_events` (`user_id`,`at`);--> statement-breakpoint
CREATE TABLE `partner_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`from_user` text NOT NULL,
	`to_user` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`responded_at` integer
);
--> statement-breakpoint
CREATE INDEX `idx_inv_to` ON `partner_invites` (`to_user`,`status`);--> statement-breakpoint
CREATE INDEX `idx_inv_from` ON `partner_invites` (`from_user`,`status`);--> statement-breakpoint
CREATE TABLE `partners` (
	`user_id` text PRIMARY KEY NOT NULL,
	`partner_id` text NOT NULL,
	`linked_at` integer NOT NULL,
	`last_viewed_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `partners_partner_id_unique` ON `partners` (`partner_id`);--> statement-breakpoint
CREATE TABLE `usage_counters` (
	`key` text NOT NULL,
	`day` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`key`, `day`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT 0 NOT NULL,
	`display_name` text NOT NULL,
	`handle` text,
	`handle_changed_at` integer,
	`photo_source` text DEFAULT 'none' NOT NULL,
	`google_photo_url` text,
	`profession` text,
	`city` text,
	`age_range` text,
	`goals` text DEFAULT '[]' NOT NULL,
	`payday` integer,
	`settings` text NOT NULL,
	`shard` integer NOT NULL,
	`onboarded_at` integer,
	`tutorial_completed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_handle_unique` ON `users` (`handle`);