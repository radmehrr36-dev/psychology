-- مسیر واقعی فایل پیوست (Storage path) برای ساخت Signed URL؛ attachment_url برای سازگاری قدیمی نگه داشته شد
ALTER TABLE `counselor_messages` ADD COLUMN `attachment_path` varchar(500);--> statement-breakpoint
UPDATE `counselor_messages` SET `attachment_path` = `attachment_url` WHERE `attachment_url` IS NOT NULL AND `attachment_url` NOT LIKE 'http%';
