ALTER TABLE `psychologists` ADD `approaches` json DEFAULT ('[]') NOT NULL;--> statement-breakpoint
ALTER TABLE `psychologists` ADD `languages` json DEFAULT ('[]') NOT NULL;--> statement-breakpoint
ALTER TABLE `psychologists` ADD `city` varchar(80);