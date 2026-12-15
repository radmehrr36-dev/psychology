-- هم‌ترازی ستون‌هایی که در Supabase با ALTER TABLE اضافه شده بودند و در Schema اولیه‌ی MySQL جا مانده بودند
ALTER TABLE `psychologists` ADD COLUMN `approaches` json NOT NULL DEFAULT (JSON_ARRAY());--> statement-breakpoint
ALTER TABLE `psychologists` ADD COLUMN `education` text;--> statement-breakpoint
ALTER TABLE `psychologists` ADD COLUMN `license_number` varchar(80);--> statement-breakpoint
ALTER TABLE `psychologists` ADD COLUMN `languages` json NOT NULL DEFAULT (JSON_ARRAY('فارسی'));--> statement-breakpoint
ALTER TABLE `psychologists` ADD COLUMN `city` varchar(120);--> statement-breakpoint
ALTER TABLE `psychologists` ADD COLUMN `center_id` varchar(36);--> statement-breakpoint
ALTER TABLE `counselor_sessions` ADD COLUMN `join_info` text;--> statement-breakpoint
ALTER TABLE `counselor_sessions` ADD COLUMN `contact_info` text;--> statement-breakpoint
ALTER TABLE `counselor_messages` ADD COLUMN `attachment_kind` varchar(24);--> statement-breakpoint
ALTER TABLE `counselor_messages` ADD COLUMN `delivered_at` datetime(3);--> statement-breakpoint
ALTER TABLE `admin_notification_reads` RENAME COLUMN `created_at` TO `read_at`;
