CREATE TABLE `leave_periods` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`start_day` text NOT NULL,
	`end_day` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "leave_periods_range" CHECK("leave_periods"."start_day" <= "leave_periods"."end_day")
);
--> statement-breakpoint
CREATE INDEX `leave_periods_user` ON `leave_periods` (`user_id`,`start_day`);--> statement-breakpoint
ALTER TABLE `spaces` ADD `is_work` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `work_days` text DEFAULT '12345' NOT NULL;