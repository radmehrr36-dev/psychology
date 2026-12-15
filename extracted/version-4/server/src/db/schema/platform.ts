import { bigint, boolean, index, int, json, mysqlTable, smallint, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { createdAt, pk, stamp, str, uid, updatedAt, users } from "./core.js";

/* ═══════════ پشتیبانی ═══════════ */

export const supportMessages = mysqlTable("support_messages", {
  id: pk(),
  subject: str("subject", 200).notNull(),
  body: text("body").notNull(),
  category: str("category", 24).notNull().default("general"),
  priority: str("priority", 16).notNull().default("normal"),
  status: str("status", 24).notNull().default("new"),
  channel: str("channel", 24).notNull().default("form"),
  requesterName: str("requester_name", 160),
  requesterEmail: str("requester_email", 320).notNull(),
  requesterId: uid("requester_id").references(() => users.id, { onDelete: "set null" }),
  assignedTo: uid("assigned_to").references(() => users.id, { onDelete: "set null" }),
  internalNote: text("internal_note"),
  lastReplyAt: stamp("last_reply_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("ticket_status_idx").on(t.status, t.priority), index("ticket_requester_idx").on(t.requesterId, t.createdAt), index("ticket_assigned_idx").on(t.assignedTo, t.status)]);

export const supportReplies = mysqlTable("support_replies", {
  id: pk(),
  messageId: uid("message_id").notNull().references(() => supportMessages.id, { onDelete: "cascade" }),
  authorId: uid("author_id").references(() => users.id, { onDelete: "set null" }),
  authorEmail: str("author_email", 320),
  authorKind: str("author_kind", 24).notNull().default("user"),
  authorName: str("author_name", 160),
  body: text("body").notNull(),
  isInternal: boolean("is_internal").notNull().default(false),
  deliveryStatus: str("delivery_status", 24).notNull().default("stored"),
  createdAt: createdAt(),
}, (t) => [index("reply_ticket_idx").on(t.messageId, t.createdAt)]);

export const supportAiConversations = mysqlTable("support_ai_conversations", {
  id: pk(),
  userId: uid("user_id").references(() => users.id, { onDelete: "cascade" }),
  ticketId: uid("ticket_id").references(() => supportMessages.id, { onDelete: "set null" }),
  messages: json("messages").$type<unknown[]>().notNull().default([]),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ═══════════ هوش مصنوعی ═══════════ */

export const aiSubsystems = mysqlTable("ai_subsystems", {
  key: str("key", 40).primaryKey(),
  displayName: str("display_name", 120).notNull(),
  isEnabled: boolean("is_enabled").notNull().default(true),
  executionOrder: json("execution_order").$type<string[]>().notNull().default([]),
  executionStrategy: str("execution_strategy", 24).notNull().default("sequential_all"),
  cooldownHours: int("cooldown_hours").notNull().default(12),
  maxRetries: smallint("max_retries").notNull().default(2),
  systemPrompt: text("system_prompt"),
  promptVersion: int("prompt_version").notNull().default(1),
  updatedAt: updatedAt(),
});

export const aiCredentials = mysqlTable("ai_credentials", {
  id: pk(),
  name: str("name", 120).notNull(),
  provider: str("provider", 24).notNull(),
  model: str("model", 120).notNull(),
  /** AES-256-GCM: iv:tag:ciphertext (base64) — کلید اصلی خارج از دیتابیس */
  secretRef: text("secret_ref").notNull(),
  maskedPreview: str("masked_preview", 40).notNull().default("••••"),
  isActive: boolean("is_active").notNull().default(false),
  health: str("health", 24).notNull().default("unknown"),
  consecErrors: int("consec_errors").notNull().default(0),
  rateLimitedUntil: stamp("rate_limited_until"),
  lastUsedAt: stamp("last_used_at"),
  lastErrorAt: stamp("last_error_at"),
  lastError: str("last_error", 200),
  totalRequests: bigint("total_requests", { mode: "number" }).notNull().default(0),
  totalOk: bigint("total_ok", { mode: "number" }).notNull().default(0),
  totalErrors: bigint("total_errors", { mode: "number" }).notNull().default(0),
  totalRateLimits: bigint("total_rate_limits", { mode: "number" }).notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("cred_health_idx").on(t.isActive, t.health)]);

export const aiPools = mysqlTable("ai_pools", {
  id: pk(),
  subsystemKey: str("subsystem_key", 40).notNull().references(() => aiSubsystems.key, { onDelete: "cascade" }),
  provider: str("provider", 24).notNull(),
  model: str("model", 120).notNull(),
  displayName: str("display_name", 120).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("pool_uq").on(t.subsystemKey, t.provider, t.model)]);

export const aiPoolMembers = mysqlTable("ai_pool_members", {
  id: pk(),
  poolId: uid("pool_id").notNull().references(() => aiPools.id, { onDelete: "cascade" }),
  credentialId: uid("credential_id").notNull().references(() => aiCredentials.id, { onDelete: "cascade" }),
  sortOrder: int("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("pool_member_uq").on(t.poolId, t.credentialId)]);

export const aiRotationState = mysqlTable("ai_rotation_state", {
  poolId: uid("pool_id").primaryKey().references(() => aiPools.id, { onDelete: "cascade" }),
  lastPosition: int("last_position").notNull().default(-1),
  updatedAt: updatedAt(),
});

export const aiRequestLogs = mysqlTable("ai_request_logs", {
  id: pk(),
  subsystemKey: str("subsystem_key", 40).notNull(),
  poolId: uid("pool_id").references(() => aiPools.id, { onDelete: "set null" }),
  credentialId: uid("credential_id").references(() => aiCredentials.id, { onDelete: "set null" }),
  model: str("model", 120),
  status: str("status", 24).notNull(),
  latencyMs: int("latency_ms"),
  promptChars: int("prompt_chars"),
  errorCode: str("error_code", 60),
  userId: uid("user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("ailog_sub_idx").on(t.subsystemKey, t.createdAt), index("ailog_cred_idx").on(t.credentialId, t.createdAt)]);

export const aiRequestQueue = mysqlTable("ai_request_queue", {
  id: pk(),
  subsystemKey: str("subsystem_key", 40).notNull(),
  payload: json("payload").$type<Record<string, unknown>>().notNull().default({}),
  status: str("status", 24).notNull().default("queued"),
  attempts: int("attempts").notNull().default(0),
  nextRunAt: stamp("next_run_at").notNull().$defaultFn(() => new Date()),
  lastError: str("last_error", 200),
  userId: uid("user_id").references(() => users.id, { onDelete: "set null" }),
  claimedAt: stamp("claimed_at"),
  createdAt: createdAt(),
}, (t) => [index("queue_status_idx").on(t.status, t.nextRunAt)]);

export const aiPrompts = mysqlTable("ai_prompts", {
  id: pk(),
  subsystemKey: str("subsystem_key", 40).notNull().references(() => aiSubsystems.key, { onDelete: "cascade" }),
  name: str("name", 120).notNull(),
  content: text("content").notNull(),
  version: int("version").notNull().default(1),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index("prompt_sub_idx").on(t.subsystemKey, t.isActive, t.version)]);

export const aiUserQuotas = mysqlTable("ai_user_quotas", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  subsystemKey: str("subsystem_key", 40).notNull(),
  windowStart: stamp("window_start").notNull(),
  used: int("used").notNull().default(0),
  dailyLimit: int("daily_limit").notNull().default(60),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("quota_uq").on(t.userId, t.subsystemKey, t.windowStart)]);

export { varchar };
