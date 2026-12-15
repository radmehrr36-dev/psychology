CREATE TABLE `account_login_methods` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`kind` varchar(16) NOT NULL,
	`value` varchar(191) NOT NULL,
	`is_verified` boolean NOT NULL DEFAULT false,
	`is_primary` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `account_login_methods_id` PRIMARY KEY(`id`),
	CONSTRAINT `login_method_uq` UNIQUE(`kind`,`value`)
);
--> statement-breakpoint
CREATE TABLE `admin_invites` (
	`id` varchar(36) NOT NULL,
	`email` varchar(320) NOT NULL,
	`role` varchar(40) NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'pending',
	`token_hash` varchar(64),
	`invited_by` varchar(36),
	`invited_by_email` varchar(320),
	`expires_at` datetime(3) NOT NULL,
	`accepted_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `admin_invites_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `admin_notification_reads` (
	`user_id` varchar(36) NOT NULL,
	`item_key` varchar(120) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `admin_notification_reads_user_id_item_key_pk` PRIMARY KEY(`user_id`,`item_key`)
);
--> statement-breakpoint
CREATE TABLE `admin_preferences` (
	`user_id` varchar(36) NOT NULL,
	`preferences` json NOT NULL DEFAULT ('{}'),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `admin_preferences_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
CREATE TABLE `ai_credentials` (
	`id` varchar(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`provider` varchar(24) NOT NULL,
	`model` varchar(120) NOT NULL,
	`secret_ref` text NOT NULL,
	`masked_preview` varchar(40) NOT NULL DEFAULT '••••',
	`is_active` boolean NOT NULL DEFAULT false,
	`health` varchar(24) NOT NULL DEFAULT 'unknown',
	`consec_errors` int NOT NULL DEFAULT 0,
	`rate_limited_until` datetime(3),
	`last_used_at` datetime(3),
	`last_error_at` datetime(3),
	`last_error` varchar(200),
	`total_requests` bigint NOT NULL DEFAULT 0,
	`total_ok` bigint NOT NULL DEFAULT 0,
	`total_errors` bigint NOT NULL DEFAULT 0,
	`total_rate_limits` bigint NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ai_credentials_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `ai_pool_members` (
	`id` varchar(36) NOT NULL,
	`pool_id` varchar(36) NOT NULL,
	`credential_id` varchar(36) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ai_pool_members_id` PRIMARY KEY(`id`),
	CONSTRAINT `pool_member_uq` UNIQUE(`pool_id`,`credential_id`)
);
--> statement-breakpoint
CREATE TABLE `ai_pools` (
	`id` varchar(36) NOT NULL,
	`subsystem_key` varchar(40) NOT NULL,
	`provider` varchar(24) NOT NULL,
	`model` varchar(120) NOT NULL,
	`display_name` varchar(120) NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ai_pools_id` PRIMARY KEY(`id`),
	CONSTRAINT `pool_uq` UNIQUE(`subsystem_key`,`provider`,`model`)
);
--> statement-breakpoint
CREATE TABLE `ai_prompts` (
	`id` varchar(36) NOT NULL,
	`subsystem_key` varchar(40) NOT NULL,
	`name` varchar(120) NOT NULL,
	`content` text NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ai_prompts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `ai_request_logs` (
	`id` varchar(36) NOT NULL,
	`subsystem_key` varchar(40) NOT NULL,
	`pool_id` varchar(36),
	`credential_id` varchar(36),
	`model` varchar(120),
	`status` varchar(24) NOT NULL,
	`latency_ms` int,
	`prompt_chars` int,
	`error_code` varchar(60),
	`user_id` varchar(36),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ai_request_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `ai_request_queue` (
	`id` varchar(36) NOT NULL,
	`subsystem_key` varchar(40) NOT NULL,
	`payload` json NOT NULL DEFAULT ('{}'),
	`status` varchar(24) NOT NULL DEFAULT 'queued',
	`attempts` int NOT NULL DEFAULT 0,
	`next_run_at` datetime(3) NOT NULL,
	`last_error` varchar(200),
	`user_id` varchar(36),
	`claimed_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ai_request_queue_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `ai_rotation_state` (
	`pool_id` varchar(36) NOT NULL,
	`last_position` int NOT NULL DEFAULT -1,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ai_rotation_state_pool_id` PRIMARY KEY(`pool_id`)
);
--> statement-breakpoint
CREATE TABLE `ai_subsystems` (
	`key` varchar(40) NOT NULL,
	`display_name` varchar(120) NOT NULL,
	`is_enabled` boolean NOT NULL DEFAULT true,
	`execution_order` json NOT NULL DEFAULT ('[]'),
	`execution_strategy` varchar(24) NOT NULL DEFAULT 'sequential_all',
	`cooldown_hours` int NOT NULL DEFAULT 12,
	`max_retries` smallint NOT NULL DEFAULT 2,
	`system_prompt` text,
	`prompt_version` int NOT NULL DEFAULT 1,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ai_subsystems_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `ai_user_quotas` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`subsystem_key` varchar(40) NOT NULL,
	`window_start` datetime(3) NOT NULL,
	`used` int NOT NULL DEFAULT 0,
	`daily_limit` int NOT NULL DEFAULT 60,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ai_user_quotas_id` PRIMARY KEY(`id`),
	CONSTRAINT `quota_uq` UNIQUE(`user_id`,`subsystem_key`,`window_start`)
);
--> statement-breakpoint
CREATE TABLE `articles` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(90) NOT NULL,
	`title` varchar(240) NOT NULL,
	`excerpt` text,
	`body` text,
	`author_name` varchar(160),
	`category_id` varchar(36),
	`magazine_id` varchar(36),
	`cover_url` text,
	`cover_alt` varchar(240),
	`tags` json NOT NULL DEFAULT ('[]'),
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`review_status` varchar(24) NOT NULL DEFAULT 'pending',
	`published_at` datetime(3),
	`seo_title` varchar(240),
	`seo_description` text,
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `articles_id` PRIMARY KEY(`id`),
	CONSTRAINT `articles_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `assistant_conversations` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`kind` varchar(24) NOT NULL DEFAULT 'assistant',
	`context_id` varchar(36),
	`title` varchar(160) NOT NULL DEFAULT 'گفت‌وگوی جدید',
	`payload` json NOT NULL DEFAULT ('{}'),
	`archived_at` datetime(3),
	`last_message_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `assistant_conversations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `assistant_messages` (
	`id` varchar(36) NOT NULL,
	`conversation_id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`role` varchar(16) NOT NULL,
	`body` text NOT NULL,
	`meta` json NOT NULL DEFAULT ('{}'),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `assistant_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` varchar(36) NOT NULL,
	`actor_id` varchar(36),
	`actor_email` varchar(320),
	`actor_role` varchar(40),
	`action` varchar(120) NOT NULL,
	`resource_type` varchar(80) NOT NULL,
	`resource_id` varchar(191),
	`result` varchar(16) NOT NULL DEFAULT 'success',
	`metadata` json NOT NULL DEFAULT ('{}'),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `audit_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `auth_otps` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`purpose` varchar(32) NOT NULL,
	`destination` varchar(191) NOT NULL,
	`code_hash` varchar(128) NOT NULL,
	`payload` json NOT NULL DEFAULT ('{}'),
	`attempts` int NOT NULL DEFAULT 0,
	`max_attempts` int NOT NULL DEFAULT 5,
	`resend_count` int NOT NULL DEFAULT 0,
	`expires_at` datetime(3) NOT NULL,
	`consumed_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `auth_otps_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `auth_rate_events` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`bucket` varchar(191) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `auth_rate_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `books` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(90) NOT NULL,
	`title` varchar(240) NOT NULL,
	`author` varchar(200),
	`description` text,
	`cover_url` text,
	`cover_alt` varchar(240),
	`publisher` varchar(160),
	`published_year` int,
	`isbn` varchar(32),
	`category_id` varchar(36),
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`published_at` datetime(3),
	`resource_url` text,
	`resource_is_public` boolean NOT NULL DEFAULT false,
	`seo_title` varchar(240),
	`seo_description` text,
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `books_id` PRIMARY KEY(`id`),
	CONSTRAINT `books_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(120) NOT NULL,
	`name` varchar(160) NOT NULL,
	`kind` varchar(24) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `categories_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `center_memberships` (
	`id` varchar(36) NOT NULL,
	`center_id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`staff_role` varchar(24) NOT NULL DEFAULT 'staff',
	`permissions` json NOT NULL DEFAULT ('{}'),
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `center_memberships_id` PRIMARY KEY(`id`),
	CONSTRAINT `membership_uq` UNIQUE(`center_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `center_services` (
	`id` varchar(36) NOT NULL,
	`center_id` varchar(36),
	`psychologist_id` varchar(36),
	`title` varchar(160) NOT NULL,
	`service_type` varchar(24) NOT NULL DEFAULT 'session',
	`duration_minutes` int,
	`price_irr` int,
	`is_active` boolean NOT NULL DEFAULT false,
	`metadata` json NOT NULL DEFAULT ('{}'),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `center_services_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `client_consents` (
	`id` varchar(36) NOT NULL,
	`relationship_id` varchar(36) NOT NULL,
	`client_user_id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'granted',
	`scope_view_profile` boolean NOT NULL DEFAULT true,
	`scope_view_tests` boolean NOT NULL DEFAULT false,
	`scope_assign_tests` boolean NOT NULL DEFAULT true,
	`scope_manage_paths` boolean NOT NULL DEFAULT true,
	`scope_messaging` boolean NOT NULL DEFAULT true,
	`scope_sessions` boolean NOT NULL DEFAULT true,
	`scope_ai_summary` boolean NOT NULL DEFAULT false,
	`consent_version` varchar(16) NOT NULL DEFAULT 'v1',
	`granted_at` datetime(3) NOT NULL,
	`revoked_at` datetime(3),
	`revoke_reason` text,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `client_consents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `content_requests` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`title` varchar(200) NOT NULL,
	`kind` varchar(24) NOT NULL,
	`note` text,
	`source_query` varchar(240),
	`status` varchar(24) NOT NULL DEFAULT 'new',
	`admin_note` text,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `content_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counseling_centers` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(120) NOT NULL,
	`name` varchar(160) NOT NULL,
	`description` text,
	`settings` json NOT NULL DEFAULT ('{}'),
	`is_active` boolean NOT NULL DEFAULT false,
	`created_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `counseling_centers_id` PRIMARY KEY(`id`),
	CONSTRAINT `center_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `counselor_access_logs` (
	`id` varchar(36) NOT NULL,
	`relationship_id` varchar(36),
	`psychologist_user_id` varchar(36) NOT NULL,
	`client_user_id` varchar(36),
	`actor_user_id` varchar(36) NOT NULL,
	`action` varchar(80) NOT NULL,
	`resource_type` varchar(80) NOT NULL,
	`resource_id` varchar(191),
	`metadata` json NOT NULL DEFAULT ('{}'),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_access_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_ai_drafts` (
	`id` varchar(36) NOT NULL,
	`relationship_id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`draft_type` varchar(40) NOT NULL,
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`content` json NOT NULL DEFAULT ('{}'),
	`approved_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_ai_drafts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_availability` (
	`id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`psychologist_id` varchar(36) NOT NULL,
	`center_id` varchar(36),
	`weekday` smallint,
	`specific_date` date,
	`start_time` time NOT NULL,
	`end_time` time NOT NULL,
	`slot_minutes` int NOT NULL DEFAULT 50,
	`session_mode` varchar(24) NOT NULL DEFAULT 'online',
	`location_note` varchar(300),
	`is_blocked` boolean NOT NULL DEFAULT false,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_availability_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_exercise_submissions` (
	`id` varchar(36) NOT NULL,
	`exercise_id` varchar(36) NOT NULL,
	`path_id` varchar(36) NOT NULL,
	`relationship_id` varchar(36) NOT NULL,
	`client_user_id` varchar(36) NOT NULL,
	`submission_date` date NOT NULL,
	`status` varchar(24) NOT NULL DEFAULT 'submitted',
	`response` json NOT NULL DEFAULT ('{}'),
	`client_feedback` text,
	`counselor_feedback` text,
	`counselor_feedback_at` datetime(3),
	`counselor_feedback_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_exercise_submissions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_messages` (
	`id` varchar(36) NOT NULL,
	`relationship_id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`client_user_id` varchar(36) NOT NULL,
	`sender_user_id` varchar(36) NOT NULL,
	`sender_kind` varchar(24) NOT NULL,
	`body` text NOT NULL,
	`attachment_url` varchar(500),
	`attachment_title` varchar(200),
	`attachment_mime` varchar(120),
	`attachment_size` int,
	`read_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_path_events` (
	`id` varchar(36) NOT NULL,
	`path_id` varchar(36) NOT NULL,
	`actor_user_id` varchar(36),
	`actor_kind` varchar(24) NOT NULL DEFAULT 'system',
	`event_type` varchar(60) NOT NULL,
	`summary` varchar(500) NOT NULL,
	`metadata` json NOT NULL DEFAULT ('{}'),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_path_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_path_exercises` (
	`id` varchar(36) NOT NULL,
	`path_id` varchar(36) NOT NULL,
	`step_id` varchar(36) NOT NULL,
	`template_exercise_id` varchar(36),
	`title` varchar(180) NOT NULL,
	`description` text,
	`instructions` text NOT NULL,
	`exercise_type` varchar(24) NOT NULL DEFAULT 'reflection',
	`content` json NOT NULL DEFAULT ('{}'),
	`duration_minutes` int,
	`start_date` date,
	`due_date` date,
	`recurrence` varchar(16) NOT NULL DEFAULT 'none',
	`attachment_title` varchar(200),
	`attachment_url` varchar(500),
	`library_item_type` varchar(24),
	`library_item_slug` varchar(120),
	`counselor_note` text,
	`counselor_feedback` text,
	`counselor_feedback_at` datetime(3),
	`is_required` boolean NOT NULL DEFAULT true,
	`status` varchar(24) NOT NULL DEFAULT 'pending',
	`sort_order` int NOT NULL DEFAULT 0,
	`archived_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_path_exercises_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_path_steps` (
	`id` varchar(36) NOT NULL,
	`path_id` varchar(36) NOT NULL,
	`step_order` int NOT NULL DEFAULT 0,
	`title` varchar(180) NOT NULL,
	`description` text,
	`goal` text,
	`entry_condition_type` varchar(40) NOT NULL DEFAULT 'none',
	`entry_condition_note` text,
	`unlock_date` date,
	`status` varchar(24) NOT NULL DEFAULT 'locked',
	`unlocked_at` datetime(3),
	`completed_at` datetime(3),
	`archived_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_path_steps_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_paths` (
	`id` varchar(36) NOT NULL,
	`relationship_id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`client_user_id` varchar(36) NOT NULL,
	`center_id` varchar(36),
	`title` varchar(180) NOT NULL,
	`description` text,
	`goal` text,
	`planned_steps_count` int,
	`active_step_id` varchar(36),
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`started_at` datetime(3),
	`paused_at` datetime(3),
	`completed_at` datetime(3),
	`archived_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_paths_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_private_notes` (
	`id` varchar(36) NOT NULL,
	`relationship_id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`title` varchar(180),
	`body` text NOT NULL,
	`category` varchar(32) NOT NULL DEFAULT 'general',
	`is_pinned` boolean NOT NULL DEFAULT false,
	`archived_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_private_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_session_reminders` (
	`id` varchar(36) NOT NULL,
	`session_id` varchar(36) NOT NULL,
	`relationship_id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`client_user_id` varchar(36) NOT NULL,
	`message` varchar(500) NOT NULL,
	`channel` varchar(24) NOT NULL DEFAULT 'in_app',
	`read_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_session_reminders_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_sessions` (
	`id` varchar(36) NOT NULL,
	`relationship_id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`client_user_id` varchar(36) NOT NULL,
	`center_id` varchar(36),
	`service_id` varchar(36),
	`order_ref` varchar(80),
	`title` varchar(160) NOT NULL,
	`session_mode` varchar(24) NOT NULL DEFAULT 'online',
	`scheduled_at` datetime(3) NOT NULL,
	`duration_minutes` int NOT NULL DEFAULT 50,
	`ends_at` datetime(3) NOT NULL,
	`status` varchar(32) NOT NULL DEFAULT 'requested',
	`meeting_url` varchar(500),
	`location_note` varchar(300),
	`client_note` text,
	`counselor_note` text,
	`cancel_reason` text,
	`cancelled_by` varchar(36),
	`requested_by` varchar(24) NOT NULL DEFAULT 'client',
	`proposed_alternative_at` datetime(3),
	`proposed_alternative_by` varchar(36),
	`proposed_alternative_note` varchar(300),
	`reminder_sent_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `counselor_test_assignments` (
	`id` varchar(36) NOT NULL,
	`relationship_id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`client_user_id` varchar(36) NOT NULL,
	`test_id` varchar(36) NOT NULL,
	`attempt_id` varchar(36),
	`note_for_client` text,
	`due_date` date,
	`status` varchar(24) NOT NULL DEFAULT 'assigned',
	`assigned_at` datetime(3) NOT NULL,
	`completed_at` datetime(3),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `counselor_test_assignments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `improvement_exercises` (
	`id` varchar(36) NOT NULL,
	`title` varchar(150) NOT NULL,
	`description` text,
	`goal` text,
	`category` varchar(60) NOT NULL,
	`instructions` text NOT NULL,
	`duration_minutes` int,
	`exercise_type` varchar(24) NOT NULL DEFAULT 'reflection',
	`content` json NOT NULL DEFAULT ('{}'),
	`response_required` boolean NOT NULL DEFAULT false,
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`version` int NOT NULL DEFAULT 1,
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `improvement_exercises_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `improvement_path_activities` (
	`id` varchar(36) NOT NULL,
	`step_id` varchar(36) NOT NULL,
	`exercise_id` varchar(36) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`is_required` boolean NOT NULL DEFAULT true,
	`suggested_time` varchar(40),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `improvement_path_activities_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `improvement_path_steps` (
	`id` varchar(36) NOT NULL,
	`path_id` varchar(36) NOT NULL,
	`day_number` int NOT NULL,
	`title` varchar(150) NOT NULL,
	`description` text,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `improvement_path_steps_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `improvement_paths` (
	`id` varchar(36) NOT NULL,
	`title` varchar(150) NOT NULL,
	`description` text,
	`goal` text,
	`topic` varchar(60) NOT NULL,
	`user_description` text,
	`duration_days` int NOT NULL,
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`version` int NOT NULL DEFAULT 1,
	`sort_order` int NOT NULL DEFAULT 0,
	`exclusive_group` varchar(60),
	`published_at` datetime(3),
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `improvement_paths_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `improvement_recommendation_rules` (
	`id` varchar(36) NOT NULL,
	`title` varchar(150) NOT NULL,
	`test_id` varchar(36) NOT NULL,
	`version_id` varchar(36),
	`condition_mode` varchar(16) NOT NULL DEFAULT 'all',
	`conditions` json NOT NULL DEFAULT ('[]'),
	`path_id` varchar(36) NOT NULL,
	`priority` int NOT NULL DEFAULT 100,
	`strength` varchar(24) NOT NULL DEFAULT 'suggested',
	`is_active` boolean NOT NULL DEFAULT false,
	`admin_note` text,
	`user_note` text,
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `improvement_recommendation_rules_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `improvement_recommendations` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`attempt_id` varchar(36) NOT NULL,
	`rule_id` varchar(36),
	`path_id` varchar(36) NOT NULL,
	`rank` int NOT NULL DEFAULT 1,
	`strength` varchar(24) NOT NULL DEFAULT 'suggested',
	`reason` text,
	`explanation` json NOT NULL DEFAULT ('[]'),
	`status` varchar(24) NOT NULL DEFAULT 'new',
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `improvement_recommendations_id` PRIMARY KEY(`id`),
	CONSTRAINT `reco_attempt_path_uq` UNIQUE(`attempt_id`,`path_id`)
);
--> statement-breakpoint
CREATE TABLE `login_events` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`identifier` varchar(191),
	`method` varchar(32) NOT NULL,
	`result` varchar(16) NOT NULL,
	`ip` varchar(64),
	`user_agent` varchar(300),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `login_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `magazines` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(90) NOT NULL,
	`title` varchar(240) NOT NULL,
	`issue_number` varchar(40),
	`description` text,
	`cover_url` text,
	`cover_alt` varchar(240),
	`pdf_url` text,
	`publisher` varchar(160),
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`published_at` datetime(3),
	`seo_title` varchar(240),
	`seo_description` text,
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `magazines_id` PRIMARY KEY(`id`),
	CONSTRAINT `magazines_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `media` (
	`id` varchar(36) NOT NULL,
	`bucket` varchar(40) NOT NULL DEFAULT 'site-media',
	`storage_path` varchar(400) NOT NULL,
	`public_url` text,
	`title` varchar(240),
	`alt_text` varchar(300),
	`mime_type` varchar(120) NOT NULL,
	`kind` varchar(24) NOT NULL DEFAULT 'image',
	`size_bytes` bigint NOT NULL DEFAULT 0,
	`width` int,
	`height` int,
	`content_hash` varchar(64),
	`is_public` boolean NOT NULL DEFAULT true,
	`uploaded_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `media_id` PRIMARY KEY(`id`),
	CONSTRAINT `media_path_uq` UNIQUE(`bucket`,`storage_path`)
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`kind` varchar(40) NOT NULL,
	`title` varchar(160) NOT NULL,
	`body` varchar(600) NOT NULL,
	`link` varchar(300),
	`related_id` varchar(36),
	`is_read` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `oauth_states` (
	`id` varchar(36) NOT NULL,
	`state_hash` varchar(64) NOT NULL,
	`mode` varchar(16) NOT NULL DEFAULT 'login',
	`user_id` varchar(36),
	`next_path` varchar(300),
	`expires_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `oauth_states_id` PRIMARY KEY(`id`),
	CONSTRAINT `oauth_state_uq` UNIQUE(`state_hash`)
);
--> statement-breakpoint
CREATE TABLE `pages` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(90) NOT NULL,
	`title` varchar(240) NOT NULL,
	`content` text NOT NULL,
	`meta_description` text,
	`seo_title` varchar(240),
	`social_image_url` text,
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`published_at` datetime(3),
	`sort_order` int NOT NULL DEFAULT 0,
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `pages_id` PRIMARY KEY(`id`),
	CONSTRAINT `pages_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `psychologist_applications` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`full_name` varchar(120) NOT NULL,
	`title` varchar(120) NOT NULL,
	`license_number` varchar(80),
	`degree` varchar(160),
	`specialties` json NOT NULL DEFAULT ('[]'),
	`years_experience` int,
	`bio` text,
	`status` varchar(24) NOT NULL DEFAULT 'pending',
	`review_note` text,
	`reviewed_by` varchar(36),
	`reviewed_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `psychologist_applications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `psychologist_clients` (
	`id` varchar(36) NOT NULL,
	`psychologist_id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`client_user_id` varchar(36),
	`center_id` varchar(36),
	`assigned_by` varchar(36),
	`display_label` varchar(120) NOT NULL,
	`invite_identifier` varchar(191),
	`invite_code` varchar(32),
	`invite_message` text,
	`initiated_by` varchar(24) NOT NULL DEFAULT 'psychologist',
	`status` varchar(32) NOT NULL DEFAULT 'invited',
	`requested_scopes` json NOT NULL DEFAULT ('{"view_profile":true,"view_tests":true,"assign_tests":true,"manage_paths":true,"messaging":true,"sessions":true,"ai_summary":false}'),
	`tags` json NOT NULL DEFAULT ('[]'),
	`connected_at` datetime(3),
	`archived_at` datetime(3),
	`disconnected_at` datetime(3),
	`disconnected_by` varchar(36),
	`disconnect_reason` text,
	`last_interaction_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `psychologist_clients_id` PRIMARY KEY(`id`),
	CONSTRAINT `relationship_invite_uq` UNIQUE(`invite_code`)
);
--> statement-breakpoint
CREATE TABLE `psychologist_documents` (
	`id` varchar(36) NOT NULL,
	`psychologist_id` varchar(36),
	`application_id` varchar(36),
	`uploaded_by` varchar(36),
	`bucket` varchar(40) NOT NULL DEFAULT 'private-documents',
	`storage_path` varchar(400) NOT NULL,
	`kind` varchar(40) NOT NULL DEFAULT 'license',
	`status` varchar(24) NOT NULL DEFAULT 'pending',
	`reviewed_by` varchar(36),
	`reviewed_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `psychologist_documents_id` PRIMARY KEY(`id`),
	CONSTRAINT `doc_path_uq` UNIQUE(`bucket`,`storage_path`)
);
--> statement-breakpoint
CREATE TABLE `psychologists` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`display_name` varchar(160) NOT NULL,
	`title` varchar(160),
	`bio` text,
	`avatar_url` text,
	`credentials_summary` text,
	`specialties` json NOT NULL DEFAULT ('[]'),
	`years_experience` int,
	`consultation_modes` json NOT NULL DEFAULT ('["online"]'),
	`accepting_clients` boolean NOT NULL DEFAULT true,
	`verification_status` varchar(24) NOT NULL DEFAULT 'pending',
	`is_active` boolean NOT NULL DEFAULT false,
	`created_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `psychologists_id` PRIMARY KEY(`id`),
	CONSTRAINT `psych_user_uq` UNIQUE(`user_id`)
);
--> statement-breakpoint
CREATE TABLE `role_permissions` (
	`id` varchar(36) NOT NULL,
	`role` varchar(40) NOT NULL,
	`resource` varchar(64) NOT NULL,
	`action` varchar(64) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `role_permissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `role_perm_uq` UNIQUE(`role`,`resource`,`action`)
);
--> statement-breakpoint
CREATE TABLE `service_settings` (
	`id` varchar(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`provider` varchar(60) NOT NULL,
	`model` varchar(120),
	`is_enabled` boolean NOT NULL DEFAULT false,
	`config` json NOT NULL DEFAULT ('{}'),
	`secret_name` varchar(120),
	`last_check_at` datetime(3),
	`last_check_status` varchar(24),
	`last_error` text,
	`monthly_cap_irr` int,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `service_settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `service_name_uq` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `session_ratings` (
	`id` varchar(36) NOT NULL,
	`session_id` varchar(36) NOT NULL,
	`rater_user_id` varchar(36) NOT NULL,
	`psychologist_user_id` varchar(36) NOT NULL,
	`rating` smallint NOT NULL,
	`comment` text,
	`is_visible` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `session_ratings_id` PRIMARY KEY(`id`),
	CONSTRAINT `rating_session_uq` UNIQUE(`session_id`)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`csrf_token` varchar(64) NOT NULL,
	`user_agent` varchar(300),
	`ip` varchar(64),
	`expires_at` datetime(3) NOT NULL,
	`revoked_at` datetime(3),
	`last_seen_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `sessions_token_uq` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `site_navigation` (
	`id` varchar(36) NOT NULL,
	`location` varchar(32) NOT NULL,
	`label` varchar(60) NOT NULL,
	`href` varchar(300) NOT NULL,
	`icon` varchar(40),
	`sort_order` int NOT NULL DEFAULT 0,
	`is_active` boolean NOT NULL DEFAULT true,
	`open_in_new_tab` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `site_navigation_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `site_sections` (
	`id` varchar(36) NOT NULL,
	`key` varchar(60) NOT NULL,
	`name` varchar(160) NOT NULL,
	`config` json NOT NULL DEFAULT ('{}'),
	`draft_config` json NOT NULL DEFAULT ('{}'),
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`sort_order` int NOT NULL DEFAULT 0,
	`published_at` datetime(3),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `site_sections_id` PRIMARY KEY(`id`),
	CONSTRAINT `sections_key_uq` UNIQUE(`key`)
);
--> statement-breakpoint
CREATE TABLE `site_settings` (
	`key` varchar(64) NOT NULL,
	`value` json NOT NULL DEFAULT ('{}'),
	`is_public` boolean NOT NULL DEFAULT false,
	`updated_by` varchar(36),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `site_settings_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `support_ai_conversations` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`ticket_id` varchar(36),
	`messages` json NOT NULL DEFAULT ('[]'),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `support_ai_conversations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `support_messages` (
	`id` varchar(36) NOT NULL,
	`subject` varchar(200) NOT NULL,
	`body` text NOT NULL,
	`category` varchar(24) NOT NULL DEFAULT 'general',
	`priority` varchar(16) NOT NULL DEFAULT 'normal',
	`status` varchar(24) NOT NULL DEFAULT 'new',
	`channel` varchar(24) NOT NULL DEFAULT 'form',
	`requester_name` varchar(160),
	`requester_email` varchar(320) NOT NULL,
	`requester_id` varchar(36),
	`assigned_to` varchar(36),
	`internal_note` text,
	`last_reply_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `support_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `support_replies` (
	`id` varchar(36) NOT NULL,
	`message_id` varchar(36) NOT NULL,
	`author_id` varchar(36),
	`author_email` varchar(320),
	`author_kind` varchar(24) NOT NULL DEFAULT 'user',
	`author_name` varchar(160),
	`body` text NOT NULL,
	`is_internal` boolean NOT NULL DEFAULT false,
	`delivery_status` varchar(24) NOT NULL DEFAULT 'stored',
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `support_replies_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `test_answers` (
	`attempt_id` varchar(36) NOT NULL,
	`question_id` varchar(36) NOT NULL,
	`option_ids` json NOT NULL DEFAULT ('[]'),
	`answered_at` datetime(3) NOT NULL,
	CONSTRAINT `test_answers_attempt_id_question_id_pk` PRIMARY KEY(`attempt_id`,`question_id`)
);
--> statement-breakpoint
CREATE TABLE `test_attempts` (
	`id` varchar(36) NOT NULL,
	`test_id` varchar(36) NOT NULL,
	`version_id` varchar(36),
	`user_id` varchar(36) NOT NULL,
	`status` varchar(24) NOT NULL DEFAULT 'started',
	`started_at` datetime(3) NOT NULL,
	`completed_at` datetime(3),
	CONSTRAINT `test_attempts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `test_interpretations` (
	`id` varchar(36) NOT NULL,
	`version_id` varchar(36) NOT NULL,
	`dimension` varchar(120) NOT NULL DEFAULT 'total',
	`min_score` double NOT NULL,
	`max_score` double NOT NULL,
	`label` varchar(200) NOT NULL,
	`description` text NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `test_interpretations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `test_question_options` (
	`id` varchar(36) NOT NULL,
	`question_id` varchar(36) NOT NULL,
	`label` varchar(400) NOT NULL,
	`value` varchar(120),
	`score` double NOT NULL DEFAULT 0,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `test_question_options_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `test_questions` (
	`id` varchar(36) NOT NULL,
	`version_id` varchar(36) NOT NULL,
	`prompt` text NOT NULL,
	`help_text` text,
	`type` varchar(24) NOT NULL DEFAULT 'likert',
	`is_required` boolean NOT NULL DEFAULT true,
	`reverse_scored` boolean NOT NULL DEFAULT false,
	`dimension` varchar(120),
	`config` json NOT NULL DEFAULT ('{}'),
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `test_questions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `test_results` (
	`attempt_id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`test_id` varchar(36) NOT NULL,
	`version_id` varchar(36),
	`total_score` double NOT NULL,
	`min_score` double,
	`max_score` double,
	`dimension_scores` json NOT NULL DEFAULT ('{}'),
	`interpretation` json NOT NULL DEFAULT ('{}'),
	`subscale_interpretations` json NOT NULL DEFAULT ('[]'),
	`computed_at` datetime(3) NOT NULL,
	CONSTRAINT `test_results_attempt_id` PRIMARY KEY(`attempt_id`)
);
--> statement-breakpoint
CREATE TABLE `test_versions` (
	`id` varchar(36) NOT NULL,
	`test_id` varchar(36) NOT NULL,
	`version_label` varchar(60) NOT NULL,
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`scoring_rules` json NOT NULL DEFAULT ('{"method":"sum"}'),
	`snapshot` json,
	`package_data` json,
	`interpretation_layout` json,
	`ai_interpretation` json,
	`review_note` text,
	`created_by` varchar(36),
	`approved_by` varchar(36),
	`approved_at` datetime(3),
	`published_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `test_versions_id` PRIMARY KEY(`id`),
	CONSTRAINT `test_version_uq` UNIQUE(`test_id`,`version_label`)
);
--> statement-breakpoint
CREATE TABLE `testimonials` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`display_name` varchar(80) NOT NULL,
	`body` text NOT NULL,
	`rating` smallint,
	`account_kind` varchar(32),
	`avatar_url` text,
	`status` varchar(24) NOT NULL DEFAULT 'pending',
	`sort_order` int NOT NULL DEFAULT 0,
	`admin_note` text,
	`published_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `testimonials_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `tests` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(90) NOT NULL,
	`title_fa` varchar(240) NOT NULL,
	`title_en` varchar(240),
	`short_description` text,
	`description` text,
	`cover_url` text,
	`category_id` varchar(36),
	`duration_minutes` int,
	`report_type` varchar(60),
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`review_status` varchar(24) NOT NULL DEFAULT 'pending',
	`sort_order` int NOT NULL DEFAULT 0,
	`language` varchar(8) NOT NULL DEFAULT 'fa',
	`version` int NOT NULL DEFAULT 1,
	`scientific_lead` varchar(200),
	`is_free` boolean NOT NULL DEFAULT true,
	`price_irr` int,
	`source_reference` text,
	`license_info` text,
	`review_due_at` datetime(3),
	`ai_guidance` json,
	`package_manifest` json,
	`package_data` json,
	`published_at` datetime(3),
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `tests_id` PRIMARY KEY(`id`),
	CONSTRAINT `tests_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `user_activity_days` (
	`user_id` varchar(36) NOT NULL,
	`day` date NOT NULL,
	CONSTRAINT `user_activity_days_user_id_day_pk` PRIMARY KEY(`user_id`,`day`)
);
--> statement-breakpoint
CREATE TABLE `user_ai_paths` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`title` varchar(160) NOT NULL,
	`goal` text,
	`reason` text,
	`status` varchar(24) NOT NULL DEFAULT 'draft',
	`minutes_per_day` int,
	`review_at` date,
	`steps` json NOT NULL DEFAULT ('[]'),
	`interview` json NOT NULL DEFAULT ('{}'),
	`approved_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `user_ai_paths_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_identities` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`provider` varchar(32) NOT NULL,
	`provider_user_id` varchar(191) NOT NULL,
	`email` varchar(320),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `user_identities_id` PRIMARY KEY(`id`),
	CONSTRAINT `identity_provider_uq` UNIQUE(`provider`,`provider_user_id`)
);
--> statement-breakpoint
CREATE TABLE `user_improvement_plans` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`path_id` varchar(36),
	`path_version` int NOT NULL DEFAULT 1,
	`path_title` varchar(200) NOT NULL,
	`path_goal` text,
	`source_attempt_id` varchar(36),
	`status` varchar(24) NOT NULL DEFAULT 'active',
	`started_at` datetime(3) NOT NULL,
	`planned_end_date` date NOT NULL,
	`paused_at` datetime(3),
	`completed_at` datetime(3),
	`cancelled_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `user_improvement_plans_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_notes` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`author_id` varchar(36),
	`author_email` varchar(320),
	`note` text NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `user_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_plan_activities` (
	`id` varchar(36) NOT NULL,
	`plan_id` varchar(36) NOT NULL,
	`plan_step_id` varchar(36) NOT NULL,
	`exercise_id` varchar(36),
	`exercise_version` int NOT NULL DEFAULT 1,
	`title` varchar(200) NOT NULL,
	`goal` text,
	`instructions` text NOT NULL,
	`duration_minutes` int,
	`exercise_type` varchar(24) NOT NULL DEFAULT 'reflection',
	`content` json NOT NULL DEFAULT ('{}'),
	`response_required` boolean NOT NULL DEFAULT false,
	`is_required` boolean NOT NULL DEFAULT true,
	`suggested_time` varchar(40),
	`sort_order` int NOT NULL DEFAULT 0,
	`status` varchar(24) NOT NULL DEFAULT 'pending',
	`response` json,
	`user_note` text,
	`started_at` datetime(3),
	`completed_at` datetime(3),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `user_plan_activities_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_plan_steps` (
	`id` varchar(36) NOT NULL,
	`plan_id` varchar(36) NOT NULL,
	`day_number` int NOT NULL,
	`title` varchar(200) NOT NULL,
	`description` text,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `user_plan_steps_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` varchar(36) NOT NULL,
	`email` varchar(320),
	`email_normalized` varchar(320),
	`phone` varchar(32),
	`phone_normalized` varchar(32),
	`username` varchar(64),
	`username_normalized` varchar(64),
	`password_hash` text,
	`full_name` varchar(160),
	`first_name` varchar(80),
	`last_name` varchar(80),
	`avatar_url` text,
	`city` varchar(120),
	`bio` varchar(600),
	`birth_date` date,
	`gender` varchar(24),
	`notification_prefs` json NOT NULL DEFAULT ('{}'),
	`privacy` json NOT NULL DEFAULT ('{}'),
	`onboarding_state` json NOT NULL DEFAULT ('{}'),
	`role` varchar(40),
	`account_kind` varchar(32) NOT NULL DEFAULT 'user',
	`account_status` varchar(24) NOT NULL DEFAULT 'pending',
	`locale` varchar(8),
	`phone_verified_at` datetime(3),
	`contact_verified_at` datetime(3),
	`email_verified_at` datetime(3),
	`last_seen_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_uq` UNIQUE(`email_normalized`),
	CONSTRAINT `users_phone_uq` UNIQUE(`phone_normalized`),
	CONSTRAINT `users_username_uq` UNIQUE(`username_normalized`)
);
--> statement-breakpoint
ALTER TABLE `account_login_methods` ADD CONSTRAINT `account_login_methods_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `admin_invites` ADD CONSTRAINT `admin_invites_invited_by_users_id_fk` FOREIGN KEY (`invited_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `admin_notification_reads` ADD CONSTRAINT `admin_notification_reads_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `admin_preferences` ADD CONSTRAINT `admin_preferences_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_pool_members` ADD CONSTRAINT `ai_pool_members_pool_id_ai_pools_id_fk` FOREIGN KEY (`pool_id`) REFERENCES `ai_pools`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_pool_members` ADD CONSTRAINT `ai_pool_members_credential_id_ai_credentials_id_fk` FOREIGN KEY (`credential_id`) REFERENCES `ai_credentials`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_pools` ADD CONSTRAINT `ai_pools_subsystem_key_ai_subsystems_key_fk` FOREIGN KEY (`subsystem_key`) REFERENCES `ai_subsystems`(`key`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_prompts` ADD CONSTRAINT `ai_prompts_subsystem_key_ai_subsystems_key_fk` FOREIGN KEY (`subsystem_key`) REFERENCES `ai_subsystems`(`key`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_request_logs` ADD CONSTRAINT `ai_request_logs_pool_id_ai_pools_id_fk` FOREIGN KEY (`pool_id`) REFERENCES `ai_pools`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_request_logs` ADD CONSTRAINT `ai_request_logs_credential_id_ai_credentials_id_fk` FOREIGN KEY (`credential_id`) REFERENCES `ai_credentials`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_request_logs` ADD CONSTRAINT `ai_request_logs_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_request_queue` ADD CONSTRAINT `ai_request_queue_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_rotation_state` ADD CONSTRAINT `ai_rotation_state_pool_id_ai_pools_id_fk` FOREIGN KEY (`pool_id`) REFERENCES `ai_pools`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_user_quotas` ADD CONSTRAINT `ai_user_quotas_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `articles` ADD CONSTRAINT `articles_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `articles` ADD CONSTRAINT `articles_magazine_id_magazines_id_fk` FOREIGN KEY (`magazine_id`) REFERENCES `magazines`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `articles` ADD CONSTRAINT `articles_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `articles` ADD CONSTRAINT `articles_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assistant_conversations` ADD CONSTRAINT `assistant_conversations_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assistant_messages` ADD CONSTRAINT `assistant_messages_conversation_id_assistant_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `assistant_conversations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assistant_messages` ADD CONSTRAINT `assistant_messages_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actor_id_users_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `auth_otps` ADD CONSTRAINT `auth_otps_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `books` ADD CONSTRAINT `books_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `books` ADD CONSTRAINT `books_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `books` ADD CONSTRAINT `books_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `center_memberships` ADD CONSTRAINT `center_memberships_center_id_counseling_centers_id_fk` FOREIGN KEY (`center_id`) REFERENCES `counseling_centers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `center_memberships` ADD CONSTRAINT `center_memberships_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `center_services` ADD CONSTRAINT `center_services_center_id_counseling_centers_id_fk` FOREIGN KEY (`center_id`) REFERENCES `counseling_centers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `center_services` ADD CONSTRAINT `center_services_psychologist_id_psychologists_id_fk` FOREIGN KEY (`psychologist_id`) REFERENCES `psychologists`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `client_consents` ADD CONSTRAINT `client_consents_relationship_id_psychologist_clients_id_fk` FOREIGN KEY (`relationship_id`) REFERENCES `psychologist_clients`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `client_consents` ADD CONSTRAINT `client_consents_client_user_id_users_id_fk` FOREIGN KEY (`client_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `client_consents` ADD CONSTRAINT `client_consents_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `content_requests` ADD CONSTRAINT `content_requests_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counseling_centers` ADD CONSTRAINT `counseling_centers_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_access_logs` ADD CONSTRAINT `counselor_access_logs_relationship_id_psychologist_clients_id_fk` FOREIGN KEY (`relationship_id`) REFERENCES `psychologist_clients`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_access_logs` ADD CONSTRAINT `counselor_access_logs_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_access_logs` ADD CONSTRAINT `counselor_access_logs_client_user_id_users_id_fk` FOREIGN KEY (`client_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_access_logs` ADD CONSTRAINT `counselor_access_logs_actor_user_id_users_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_ai_drafts` ADD CONSTRAINT `counselor_ai_drafts_relationship_id_psychologist_clients_id_fk` FOREIGN KEY (`relationship_id`) REFERENCES `psychologist_clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_ai_drafts` ADD CONSTRAINT `counselor_ai_drafts_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_availability` ADD CONSTRAINT `counselor_availability_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_availability` ADD CONSTRAINT `counselor_availability_psychologist_id_psychologists_id_fk` FOREIGN KEY (`psychologist_id`) REFERENCES `psychologists`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_availability` ADD CONSTRAINT `counselor_availability_center_id_counseling_centers_id_fk` FOREIGN KEY (`center_id`) REFERENCES `counseling_centers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_exercise_submissions` ADD CONSTRAINT `counselor_exercise_submissions_exercise_id_counselor_path_exercises_id_fk` FOREIGN KEY (`exercise_id`) REFERENCES `counselor_path_exercises`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_exercise_submissions` ADD CONSTRAINT `counselor_exercise_submissions_path_id_counselor_paths_id_fk` FOREIGN KEY (`path_id`) REFERENCES `counselor_paths`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_exercise_submissions` ADD CONSTRAINT `counselor_exercise_submissions_relationship_id_psychologist_clients_id_fk` FOREIGN KEY (`relationship_id`) REFERENCES `psychologist_clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_exercise_submissions` ADD CONSTRAINT `counselor_exercise_submissions_client_user_id_users_id_fk` FOREIGN KEY (`client_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_exercise_submissions` ADD CONSTRAINT `counselor_exercise_submissions_counselor_feedback_by_users_id_fk` FOREIGN KEY (`counselor_feedback_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_messages` ADD CONSTRAINT `counselor_messages_relationship_id_psychologist_clients_id_fk` FOREIGN KEY (`relationship_id`) REFERENCES `psychologist_clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_messages` ADD CONSTRAINT `counselor_messages_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_messages` ADD CONSTRAINT `counselor_messages_client_user_id_users_id_fk` FOREIGN KEY (`client_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_messages` ADD CONSTRAINT `counselor_messages_sender_user_id_users_id_fk` FOREIGN KEY (`sender_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_path_events` ADD CONSTRAINT `counselor_path_events_path_id_counselor_paths_id_fk` FOREIGN KEY (`path_id`) REFERENCES `counselor_paths`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_path_events` ADD CONSTRAINT `counselor_path_events_actor_user_id_users_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_path_exercises` ADD CONSTRAINT `counselor_path_exercises_path_id_counselor_paths_id_fk` FOREIGN KEY (`path_id`) REFERENCES `counselor_paths`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_path_exercises` ADD CONSTRAINT `counselor_path_exercises_step_id_counselor_path_steps_id_fk` FOREIGN KEY (`step_id`) REFERENCES `counselor_path_steps`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_path_steps` ADD CONSTRAINT `counselor_path_steps_path_id_counselor_paths_id_fk` FOREIGN KEY (`path_id`) REFERENCES `counselor_paths`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_paths` ADD CONSTRAINT `counselor_paths_relationship_id_psychologist_clients_id_fk` FOREIGN KEY (`relationship_id`) REFERENCES `psychologist_clients`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_paths` ADD CONSTRAINT `counselor_paths_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_paths` ADD CONSTRAINT `counselor_paths_client_user_id_users_id_fk` FOREIGN KEY (`client_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_paths` ADD CONSTRAINT `counselor_paths_center_id_counseling_centers_id_fk` FOREIGN KEY (`center_id`) REFERENCES `counseling_centers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_private_notes` ADD CONSTRAINT `counselor_private_notes_relationship_id_psychologist_clients_id_fk` FOREIGN KEY (`relationship_id`) REFERENCES `psychologist_clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_private_notes` ADD CONSTRAINT `counselor_private_notes_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_session_reminders` ADD CONSTRAINT `counselor_session_reminders_session_id_counselor_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `counselor_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_session_reminders` ADD CONSTRAINT `counselor_session_reminders_relationship_id_psychologist_clients_id_fk` FOREIGN KEY (`relationship_id`) REFERENCES `psychologist_clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_session_reminders` ADD CONSTRAINT `counselor_session_reminders_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_session_reminders` ADD CONSTRAINT `counselor_session_reminders_client_user_id_users_id_fk` FOREIGN KEY (`client_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_sessions` ADD CONSTRAINT `counselor_sessions_relationship_id_psychologist_clients_id_fk` FOREIGN KEY (`relationship_id`) REFERENCES `psychologist_clients`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_sessions` ADD CONSTRAINT `counselor_sessions_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_sessions` ADD CONSTRAINT `counselor_sessions_client_user_id_users_id_fk` FOREIGN KEY (`client_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_sessions` ADD CONSTRAINT `counselor_sessions_center_id_counseling_centers_id_fk` FOREIGN KEY (`center_id`) REFERENCES `counseling_centers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_sessions` ADD CONSTRAINT `counselor_sessions_service_id_center_services_id_fk` FOREIGN KEY (`service_id`) REFERENCES `center_services`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_sessions` ADD CONSTRAINT `counselor_sessions_cancelled_by_users_id_fk` FOREIGN KEY (`cancelled_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_sessions` ADD CONSTRAINT `counselor_sessions_proposed_alternative_by_users_id_fk` FOREIGN KEY (`proposed_alternative_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_test_assignments` ADD CONSTRAINT `counselor_test_assignments_relationship_id_psychologist_clients_id_fk` FOREIGN KEY (`relationship_id`) REFERENCES `psychologist_clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_test_assignments` ADD CONSTRAINT `counselor_test_assignments_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_test_assignments` ADD CONSTRAINT `counselor_test_assignments_client_user_id_users_id_fk` FOREIGN KEY (`client_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_test_assignments` ADD CONSTRAINT `counselor_test_assignments_test_id_tests_id_fk` FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `counselor_test_assignments` ADD CONSTRAINT `counselor_test_assignments_attempt_id_test_attempts_id_fk` FOREIGN KEY (`attempt_id`) REFERENCES `test_attempts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_exercises` ADD CONSTRAINT `improvement_exercises_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_exercises` ADD CONSTRAINT `improvement_exercises_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_path_activities` ADD CONSTRAINT `improvement_path_activities_step_id_improvement_path_steps_id_fk` FOREIGN KEY (`step_id`) REFERENCES `improvement_path_steps`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_path_activities` ADD CONSTRAINT `improvement_path_activities_exercise_id_improvement_exercises_id_fk` FOREIGN KEY (`exercise_id`) REFERENCES `improvement_exercises`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_path_steps` ADD CONSTRAINT `improvement_path_steps_path_id_improvement_paths_id_fk` FOREIGN KEY (`path_id`) REFERENCES `improvement_paths`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_paths` ADD CONSTRAINT `improvement_paths_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_paths` ADD CONSTRAINT `improvement_paths_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_recommendation_rules` ADD CONSTRAINT `improvement_recommendation_rules_test_id_tests_id_fk` FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_recommendation_rules` ADD CONSTRAINT `improvement_recommendation_rules_version_id_test_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `test_versions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_recommendation_rules` ADD CONSTRAINT `improvement_recommendation_rules_path_id_improvement_paths_id_fk` FOREIGN KEY (`path_id`) REFERENCES `improvement_paths`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_recommendation_rules` ADD CONSTRAINT `improvement_recommendation_rules_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_recommendation_rules` ADD CONSTRAINT `improvement_recommendation_rules_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_recommendations` ADD CONSTRAINT `improvement_recommendations_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_recommendations` ADD CONSTRAINT `improvement_recommendations_attempt_id_test_attempts_id_fk` FOREIGN KEY (`attempt_id`) REFERENCES `test_attempts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_recommendations` ADD CONSTRAINT `improvement_recommendations_rule_id_improvement_recommendation_rules_id_fk` FOREIGN KEY (`rule_id`) REFERENCES `improvement_recommendation_rules`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `improvement_recommendations` ADD CONSTRAINT `improvement_recommendations_path_id_improvement_paths_id_fk` FOREIGN KEY (`path_id`) REFERENCES `improvement_paths`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `login_events` ADD CONSTRAINT `login_events_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `magazines` ADD CONSTRAINT `magazines_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `magazines` ADD CONSTRAINT `magazines_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `media` ADD CONSTRAINT `media_uploaded_by_users_id_fk` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_states` ADD CONSTRAINT `oauth_states_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pages` ADD CONSTRAINT `pages_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pages` ADD CONSTRAINT `pages_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_applications` ADD CONSTRAINT `psychologist_applications_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_applications` ADD CONSTRAINT `psychologist_applications_reviewed_by_users_id_fk` FOREIGN KEY (`reviewed_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_clients` ADD CONSTRAINT `psychologist_clients_psychologist_id_psychologists_id_fk` FOREIGN KEY (`psychologist_id`) REFERENCES `psychologists`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_clients` ADD CONSTRAINT `psychologist_clients_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_clients` ADD CONSTRAINT `psychologist_clients_client_user_id_users_id_fk` FOREIGN KEY (`client_user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_clients` ADD CONSTRAINT `psychologist_clients_center_id_counseling_centers_id_fk` FOREIGN KEY (`center_id`) REFERENCES `counseling_centers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_clients` ADD CONSTRAINT `psychologist_clients_assigned_by_users_id_fk` FOREIGN KEY (`assigned_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_clients` ADD CONSTRAINT `psychologist_clients_disconnected_by_users_id_fk` FOREIGN KEY (`disconnected_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_documents` ADD CONSTRAINT `psychologist_documents_psychologist_id_psychologists_id_fk` FOREIGN KEY (`psychologist_id`) REFERENCES `psychologists`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_documents` ADD CONSTRAINT `psychologist_documents_application_id_psychologist_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `psychologist_applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_documents` ADD CONSTRAINT `psychologist_documents_uploaded_by_users_id_fk` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologist_documents` ADD CONSTRAINT `psychologist_documents_reviewed_by_users_id_fk` FOREIGN KEY (`reviewed_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologists` ADD CONSTRAINT `psychologists_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `psychologists` ADD CONSTRAINT `psychologists_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `session_ratings` ADD CONSTRAINT `session_ratings_session_id_counselor_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `counselor_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `session_ratings` ADD CONSTRAINT `session_ratings_rater_user_id_users_id_fk` FOREIGN KEY (`rater_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `session_ratings` ADD CONSTRAINT `session_ratings_psychologist_user_id_users_id_fk` FOREIGN KEY (`psychologist_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `site_sections` ADD CONSTRAINT `site_sections_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `site_settings` ADD CONSTRAINT `site_settings_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_ai_conversations` ADD CONSTRAINT `support_ai_conversations_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_ai_conversations` ADD CONSTRAINT `support_ai_conversations_ticket_id_support_messages_id_fk` FOREIGN KEY (`ticket_id`) REFERENCES `support_messages`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_messages` ADD CONSTRAINT `support_messages_requester_id_users_id_fk` FOREIGN KEY (`requester_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_messages` ADD CONSTRAINT `support_messages_assigned_to_users_id_fk` FOREIGN KEY (`assigned_to`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_replies` ADD CONSTRAINT `support_replies_message_id_support_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `support_messages`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `support_replies` ADD CONSTRAINT `support_replies_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_answers` ADD CONSTRAINT `test_answers_attempt_id_test_attempts_id_fk` FOREIGN KEY (`attempt_id`) REFERENCES `test_attempts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_attempts` ADD CONSTRAINT `test_attempts_test_id_tests_id_fk` FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_attempts` ADD CONSTRAINT `test_attempts_version_id_test_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `test_versions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_attempts` ADD CONSTRAINT `test_attempts_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_interpretations` ADD CONSTRAINT `test_interpretations_version_id_test_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `test_versions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_question_options` ADD CONSTRAINT `test_question_options_question_id_test_questions_id_fk` FOREIGN KEY (`question_id`) REFERENCES `test_questions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_questions` ADD CONSTRAINT `test_questions_version_id_test_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `test_versions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_results` ADD CONSTRAINT `test_results_attempt_id_test_attempts_id_fk` FOREIGN KEY (`attempt_id`) REFERENCES `test_attempts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_results` ADD CONSTRAINT `test_results_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_results` ADD CONSTRAINT `test_results_test_id_tests_id_fk` FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_results` ADD CONSTRAINT `test_results_version_id_test_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `test_versions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_versions` ADD CONSTRAINT `test_versions_test_id_tests_id_fk` FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_versions` ADD CONSTRAINT `test_versions_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_versions` ADD CONSTRAINT `test_versions_approved_by_users_id_fk` FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `testimonials` ADD CONSTRAINT `testimonials_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tests` ADD CONSTRAINT `tests_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tests` ADD CONSTRAINT `tests_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tests` ADD CONSTRAINT `tests_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_activity_days` ADD CONSTRAINT `user_activity_days_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_ai_paths` ADD CONSTRAINT `user_ai_paths_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_identities` ADD CONSTRAINT `user_identities_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_improvement_plans` ADD CONSTRAINT `user_improvement_plans_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_improvement_plans` ADD CONSTRAINT `user_improvement_plans_path_id_improvement_paths_id_fk` FOREIGN KEY (`path_id`) REFERENCES `improvement_paths`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_improvement_plans` ADD CONSTRAINT `user_improvement_plans_source_attempt_id_test_attempts_id_fk` FOREIGN KEY (`source_attempt_id`) REFERENCES `test_attempts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_notes` ADD CONSTRAINT `user_notes_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_notes` ADD CONSTRAINT `user_notes_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_plan_activities` ADD CONSTRAINT `user_plan_activities_plan_id_user_improvement_plans_id_fk` FOREIGN KEY (`plan_id`) REFERENCES `user_improvement_plans`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_plan_activities` ADD CONSTRAINT `user_plan_activities_plan_step_id_user_plan_steps_id_fk` FOREIGN KEY (`plan_step_id`) REFERENCES `user_plan_steps`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_plan_activities` ADD CONSTRAINT `user_plan_activities_exercise_id_improvement_exercises_id_fk` FOREIGN KEY (`exercise_id`) REFERENCES `improvement_exercises`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_plan_steps` ADD CONSTRAINT `user_plan_steps_plan_id_user_improvement_plans_id_fk` FOREIGN KEY (`plan_id`) REFERENCES `user_improvement_plans`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `invite_email_idx` ON `admin_invites` (`email`);--> statement-breakpoint
CREATE INDEX `cred_health_idx` ON `ai_credentials` (`is_active`,`health`);--> statement-breakpoint
CREATE INDEX `prompt_sub_idx` ON `ai_prompts` (`subsystem_key`,`is_active`,`version`);--> statement-breakpoint
CREATE INDEX `ailog_sub_idx` ON `ai_request_logs` (`subsystem_key`,`created_at`);--> statement-breakpoint
CREATE INDEX `ailog_cred_idx` ON `ai_request_logs` (`credential_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `queue_status_idx` ON `ai_request_queue` (`status`,`next_run_at`);--> statement-breakpoint
CREATE INDEX `articles_status_idx` ON `articles` (`status`,`published_at`);--> statement-breakpoint
CREATE INDEX `conv_user_idx` ON `assistant_conversations` (`user_id`,`kind`,`last_message_at`);--> statement-breakpoint
CREATE INDEX `msg_conv_idx` ON `assistant_messages` (`conversation_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_created_idx` ON `audit_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `audit_actor_idx` ON `audit_logs` (`actor_id`);--> statement-breakpoint
CREATE INDEX `otp_dest_idx` ON `auth_otps` (`destination`,`purpose`);--> statement-breakpoint
CREATE INDEX `otp_user_idx` ON `auth_otps` (`user_id`);--> statement-breakpoint
CREATE INDEX `rate_bucket_idx` ON `auth_rate_events` (`bucket`,`created_at`);--> statement-breakpoint
CREATE INDEX `books_status_idx` ON `books` (`status`);--> statement-breakpoint
CREATE INDEX `categories_kind_idx` ON `categories` (`kind`,`sort_order`);--> statement-breakpoint
CREATE INDEX `consent_rel_idx` ON `client_consents` (`relationship_id`,`status`);--> statement-breakpoint
CREATE INDEX `consent_client_idx` ON `client_consents` (`client_user_id`,`status`);--> statement-breakpoint
CREATE INDEX `content_req_status_idx` ON `content_requests` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `access_rel_idx` ON `counselor_access_logs` (`relationship_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `avail_psych_idx` ON `counselor_availability` (`psychologist_user_id`,`is_active`);--> statement-breakpoint
CREATE INDEX `submission_ex_idx` ON `counselor_exercise_submissions` (`exercise_id`,`submission_date`);--> statement-breakpoint
CREATE INDEX `submission_rel_idx` ON `counselor_exercise_submissions` (`relationship_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `cmsg_rel_idx` ON `counselor_messages` (`relationship_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `cmsg_unread_idx` ON `counselor_messages` (`relationship_id`,`read_at`);--> statement-breakpoint
CREATE INDEX `cevent_path_idx` ON `counselor_path_events` (`path_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `cex_step_idx` ON `counselor_path_exercises` (`step_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `cex_path_idx` ON `counselor_path_exercises` (`path_id`,`status`);--> statement-breakpoint
CREATE INDEX `cstep_path_idx` ON `counselor_path_steps` (`path_id`,`step_order`);--> statement-breakpoint
CREATE INDEX `cpath_rel_idx` ON `counselor_paths` (`relationship_id`,`status`);--> statement-breakpoint
CREATE INDEX `cpath_client_idx` ON `counselor_paths` (`client_user_id`,`status`);--> statement-breakpoint
CREATE INDEX `note_rel_idx` ON `counselor_private_notes` (`relationship_id`,`is_pinned`);--> statement-breakpoint
CREATE INDEX `reminder_client_idx` ON `counselor_session_reminders` (`client_user_id`,`read_at`);--> statement-breakpoint
CREATE INDEX `session_psych_time_idx` ON `counselor_sessions` (`psychologist_user_id`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `session_client_time_idx` ON `counselor_sessions` (`client_user_id`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `session_rel_idx` ON `counselor_sessions` (`relationship_id`,`status`);--> statement-breakpoint
CREATE INDEX `session_overlap_idx` ON `counselor_sessions` (`psychologist_user_id`,`status`,`scheduled_at`,`ends_at`);--> statement-breakpoint
CREATE INDEX `assign_rel_idx` ON `counselor_test_assignments` (`relationship_id`,`status`);--> statement-breakpoint
CREATE INDEX `assign_client_idx` ON `counselor_test_assignments` (`client_user_id`,`status`);--> statement-breakpoint
CREATE INDEX `exercise_status_idx` ON `improvement_exercises` (`status`,`category`);--> statement-breakpoint
CREATE INDEX `path_activity_idx` ON `improvement_path_activities` (`step_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `path_step_idx` ON `improvement_path_steps` (`path_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `path_status_idx` ON `improvement_paths` (`status`,`sort_order`);--> statement-breakpoint
CREATE INDEX `rule_test_idx` ON `improvement_recommendation_rules` (`test_id`,`is_active`,`priority`);--> statement-breakpoint
CREATE INDEX `reco_user_idx` ON `improvement_recommendations` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `login_user_idx` ON `login_events` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `magazines_status_idx` ON `magazines` (`status`);--> statement-breakpoint
CREATE INDEX `media_hash_idx` ON `media` (`content_hash`);--> statement-breakpoint
CREATE INDEX `media_kind_idx` ON `media` (`kind`,`created_at`);--> statement-breakpoint
CREATE INDEX `notif_user_idx` ON `notifications` (`user_id`,`is_read`,`created_at`);--> statement-breakpoint
CREATE INDEX `pages_status_idx` ON `pages` (`status`,`sort_order`);--> statement-breakpoint
CREATE INDEX `application_user_idx` ON `psychologist_applications` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `rel_psych_idx` ON `psychologist_clients` (`psychologist_user_id`,`status`);--> statement-breakpoint
CREATE INDEX `rel_client_idx` ON `psychologist_clients` (`client_user_id`,`status`);--> statement-breakpoint
CREATE INDEX `doc_psych_idx` ON `psychologist_documents` (`psychologist_id`);--> statement-breakpoint
CREATE INDEX `psych_public_idx` ON `psychologists` (`is_active`,`verification_status`);--> statement-breakpoint
CREATE INDEX `rating_psych_idx` ON `session_ratings` (`psychologist_user_id`,`is_visible`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`,`expires_at`);--> statement-breakpoint
CREATE INDEX `nav_location_idx` ON `site_navigation` (`location`,`sort_order`);--> statement-breakpoint
CREATE INDEX `ticket_status_idx` ON `support_messages` (`status`,`priority`);--> statement-breakpoint
CREATE INDEX `ticket_requester_idx` ON `support_messages` (`requester_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ticket_assigned_idx` ON `support_messages` (`assigned_to`,`status`);--> statement-breakpoint
CREATE INDEX `reply_ticket_idx` ON `support_replies` (`message_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `attempt_user_idx` ON `test_attempts` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `attempt_test_idx` ON `test_attempts` (`test_id`);--> statement-breakpoint
CREATE INDEX `interp_version_idx` ON `test_interpretations` (`version_id`,`dimension`);--> statement-breakpoint
CREATE INDEX `option_question_idx` ON `test_question_options` (`question_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `question_version_idx` ON `test_questions` (`version_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `result_user_idx` ON `test_results` (`user_id`,`computed_at`);--> statement-breakpoint
CREATE INDEX `result_test_idx` ON `test_results` (`test_id`,`version_id`);--> statement-breakpoint
CREATE INDEX `test_version_status_idx` ON `test_versions` (`test_id`,`status`);--> statement-breakpoint
CREATE INDEX `testimonials_status_idx` ON `testimonials` (`status`,`sort_order`);--> statement-breakpoint
CREATE INDEX `tests_status_idx` ON `tests` (`status`,`sort_order`);--> statement-breakpoint
CREATE INDEX `ai_path_user_idx` ON `user_ai_paths` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `identity_user_idx` ON `user_identities` (`user_id`);--> statement-breakpoint
CREATE INDEX `plan_user_idx` ON `user_improvement_plans` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `notes_user_idx` ON `user_notes` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `plan_activity_idx` ON `user_plan_activities` (`plan_id`,`status`);--> statement-breakpoint
CREATE INDEX `plan_activity_step_idx` ON `user_plan_activities` (`plan_step_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `plan_step_idx` ON `user_plan_steps` (`plan_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `users_kind_status_idx` ON `users` (`account_kind`,`account_status`);--> statement-breakpoint
CREATE INDEX `users_role_idx` ON `users` (`role`);