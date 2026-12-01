CREATE TABLE `ai_conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_aic_user` ON `ai_conversations` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `ai_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`conversation_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`text` text NOT NULL,
	`cards` text DEFAULT '[]' NOT NULL,
	`sources` text DEFAULT '[]' NOT NULL,
	`provider` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_aim_conv` ON `ai_messages` (`conversation_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `applied_mutations` (
	`user_id` text NOT NULL,
	`mutation_id` text NOT NULL,
	`applied_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `mutation_id`)
);
--> statement-breakpoint
CREATE TABLE `budgets` (
	`user_id` text NOT NULL,
	`period` text NOT NULL,
	`total_amount` integer NOT NULL,
	`basis` text NOT NULL,
	`pos` text NOT NULL,
	`copied_from` text,
	`updated_seq` integer NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `period`)
);
--> statement-breakpoint
CREATE INDEX `idx_budget_sync` ON `budgets` (`user_id`,`updated_seq`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`icon` text NOT NULL,
	`color` text NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`updated_seq` integer NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_categories_sync` ON `categories` (`user_id`,`updated_seq`);--> statement-breakpoint
CREATE TABLE `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`target_amount` integer NOT NULL,
	`saved_amount` integer DEFAULT 0 NOT NULL,
	`deadline` text,
	`wallet_id` text,
	`color` text NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	`updated_seq` integer NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_goals_sync` ON `goals` (`user_id`,`updated_seq`);--> statement-breakpoint
CREATE TABLE `receipts_index` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`tx_id` text,
	`width` integer,
	`height` integer,
	`bytes` integer NOT NULL,
	`ocr` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`updated_seq` integer NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_ri_sync` ON `receipts_index` (`user_id`,`updated_seq`);--> statement-breakpoint
CREATE INDEX `idx_ri_exp` ON `receipts_index` (`expires_at`);--> statement-breakpoint
CREATE TABLE `recurring` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`template` text NOT NULL,
	`rule` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`next_run_date` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`last_run_date` text,
	`updated_seq` integer NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_rec_sync` ON `recurring` (`user_id`,`updated_seq`);--> statement-breakpoint
CREATE INDEX `idx_rec_due` ON `recurring` (`active`,`next_run_date`);--> statement-breakpoint
CREATE TABLE `summaries` (
	`user_id` text NOT NULL,
	`month` text NOT NULL,
	`income` integer DEFAULT 0 NOT NULL,
	`expense` integer DEFAULT 0 NOT NULL,
	`tx_count` integer DEFAULT 0 NOT NULL,
	`by_category` text DEFAULT '{}' NOT NULL,
	`by_wallet` text DEFAULT '{}' NOT NULL,
	`by_day` text DEFAULT '{}' NOT NULL,
	`updated_seq` integer NOT NULL,
	PRIMARY KEY(`user_id`, `month`)
);
--> statement-breakpoint
CREATE INDEX `idx_sum_sync` ON `summaries` (`user_id`,`updated_seq`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`amount` integer NOT NULL,
	`wallet_id` text NOT NULL,
	`to_wallet_id` text,
	`category_id` text,
	`goal_id` text,
	`note` text DEFAULT '' NOT NULL,
	`merchant` text,
	`items` text DEFAULT '[]' NOT NULL,
	`occurred_at` integer NOT NULL,
	`local_date` text NOT NULL,
	`month` text NOT NULL,
	`receipt_ids` text DEFAULT '[]' NOT NULL,
	`source` text NOT NULL,
	`recurring_id` text,
	`updated_seq` integer NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "chk_tx_amount" CHECK("transactions"."amount" > 0 AND "transactions"."amount" <= 999999999999)
);
--> statement-breakpoint
CREATE INDEX `idx_tx_sync` ON `transactions` (`user_id`,`updated_seq`);--> statement-breakpoint
CREATE INDEX `idx_tx_date` ON `transactions` (`user_id`,`local_date`);--> statement-breakpoint
CREATE TABLE `user_state` (
	`user_id` text PRIMARY KEY NOT NULL,
	`seq` integer DEFAULT 0 NOT NULL,
	`receipt_count` integer DEFAULT 0 NOT NULL,
	`receipt_bytes` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `wallets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`opening_balance` integer NOT NULL,
	`balance` integer NOT NULL,
	`color` text NOT NULL,
	`hidden_from_partner` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`updated_seq` integer NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_wallets_sync` ON `wallets` (`user_id`,`updated_seq`);