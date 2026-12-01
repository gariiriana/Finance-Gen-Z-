CREATE TABLE `avatars` (
	`user_id` text PRIMARY KEY NOT NULL,
	`mime` text NOT NULL,
	`data` blob NOT NULL,
	`etag` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `receipt_blobs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`key_version` text NOT NULL,
	`nonce` blob NOT NULL,
	`data` blob NOT NULL,
	`thumb_nonce` blob NOT NULL,
	`thumb` blob NOT NULL,
	`sha256` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_rb_user` ON `receipt_blobs` (`user_id`);