import { randomUUID } from "node:crypto";
import { boolean, date, datetime, double, int, json, mysqlTable, smallint, text, time, uniqueIndex, index, varchar, bigint, primaryKey } from "drizzle-orm/mysql-core";

/* ─────────── کمک‌کننده‌های مشترک نوع داده ─────────── */
export const uid = (n: string) => varchar(n, { length: 36 });
export const pk = () => uid("id").primaryKey().$defaultFn(() => randomUUID());
export const stamp = (n: string) => datetime(n, { mode: "date", fsp: 3 });
export const createdAt = () => stamp("created_at").notNull().$defaultFn(() => new Date());
export const updatedAt = () => stamp("updated_at").notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date());
export const day = (n: string) => date(n, { mode: "string" });
export const clock = (n: string) => time(n);
export const str = (n: string, len = 255) => varchar(n, { length: len });
export const refUser = (n: string) => uid(n).references(() => users.id, { onDelete: "cascade" });

export const APP_ROLES = ["super_admin", "admin", "content_manager", "test_manager", "support_agent", "psychology_reviewer"] as const;
export const ACCOUNT_KINDS = ["user", "psychologist", "support_specialist"] as const;
export const ACCOUNT_STATUSES = ["active", "suspended", "pending"] as const;
export const PUBLISH_STATUSES = ["draft", "in_review", "published", "archived"] as const;
export const REVIEW_STATUSES = ["not_required", "pending", "approved", "rejected"] as const;
export const VERSION_STATUSES = ["draft", "in_review", "approved", "published", "archived"] as const;
export const VERIFICATION_STATUSES = ["unverified", "pending", "verified", "rejected"] as const;

/* ═══════════ هویت، نشست و مجوز ═══════════ */

/** جایگزین auth.users + public.profiles (ادغام‌شده با حفظ همه‌ی فیلدها) */
export const users = mysqlTable("users", {
  id: pk(),
  email: str("email", 320),
  emailNormalized: str("email_normalized", 320),
  phone: str("phone", 32),
  phoneNormalized: str("phone_normalized", 32),
  username: str("username", 64),
  usernameNormalized: str("username_normalized", 64),
  passwordHash: text("password_hash"),
  fullName: str("full_name", 160),
  firstName: str("first_name", 80),
  lastName: str("last_name", 80),
  avatarUrl: text("avatar_url"),
  city: str("city", 120),
  bio: str("bio", 600),
  birthDate: day("birth_date"),
  gender: str("gender", 24),
  notificationPrefs: json("notification_prefs").$type<Record<string, unknown>>().notNull().default({}),
  privacy: json("privacy").$type<Record<string, unknown>>().notNull().default({}),
  onboardingState: json("onboarding_state").$type<Record<string, unknown>>().notNull().default({}),
  role: str("role", 40),
  accountKind: str("account_kind", 32).notNull().default("user"),
  accountStatus: str("account_status", 24).notNull().default("pending"),
  locale: str("locale", 8),
  phoneVerifiedAt: stamp("phone_verified_at"),
  contactVerifiedAt: stamp("contact_verified_at"),
  emailVerifiedAt: stamp("email_verified_at"),
  lastSeenAt: stamp("last_seen_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("users_email_uq").on(t.emailNormalized),
  uniqueIndex("users_phone_uq").on(t.phoneNormalized),
  uniqueIndex("users_username_uq").on(t.usernameNormalized),
  index("users_kind_status_idx").on(t.accountKind, t.accountStatus),
  index("users_role_idx").on(t.role),
]);

export const userIdentities = mysqlTable("user_identities", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  provider: str("provider", 32).notNull(),
  providerUserId: str("provider_user_id", 191).notNull(),
  email: str("email", 320),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("identity_provider_uq").on(t.provider, t.providerUserId), index("identity_user_idx").on(t.userId)]);

export const sessions = mysqlTable("sessions", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(),
  csrfToken: varchar("csrf_token", { length: 64 }).notNull(),
  userAgent: str("user_agent", 300),
  ip: str("ip", 64),
  expiresAt: stamp("expires_at").notNull(),
  revokedAt: stamp("revoked_at"),
  lastSeenAt: stamp("last_seen_at"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("sessions_token_uq").on(t.tokenHash), index("sessions_user_idx").on(t.userId, t.expiresAt)]);

export const authOtps = mysqlTable("auth_otps", {
  id: pk(),
  userId: uid("user_id").references(() => users.id, { onDelete: "cascade" }),
  purpose: str("purpose", 32).notNull(),
  destination: str("destination", 191).notNull(),
  codeHash: varchar("code_hash", { length: 128 }).notNull(),
  payload: json("payload").$type<Record<string, unknown>>().notNull().default({}),
  attempts: int("attempts").notNull().default(0),
  maxAttempts: int("max_attempts").notNull().default(5),
  resendCount: int("resend_count").notNull().default(0),
  expiresAt: stamp("expires_at").notNull(),
  consumedAt: stamp("consumed_at"),
  createdAt: createdAt(),
}, (t) => [index("otp_dest_idx").on(t.destination, t.purpose), index("otp_user_idx").on(t.userId)]);

export const authRateEvents = mysqlTable("auth_rate_events", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  bucket: str("bucket", 191).notNull(),
  createdAt: createdAt(),
}, (t) => [index("rate_bucket_idx").on(t.bucket, t.createdAt)]);

export const oauthStates = mysqlTable("oauth_states", {
  id: pk(),
  stateHash: varchar("state_hash", { length: 64 }).notNull(),
  mode: str("mode", 16).notNull().default("login"),
  userId: uid("user_id").references(() => users.id, { onDelete: "cascade" }),
  nextPath: str("next_path", 300),
  expiresAt: stamp("expires_at").notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("oauth_state_uq").on(t.stateHash)]);

export const loginEvents = mysqlTable("login_events", {
  id: pk(),
  userId: uid("user_id").references(() => users.id, { onDelete: "set null" }),
  identifier: str("identifier", 191),
  method: str("method", 32).notNull(),
  result: str("result", 16).notNull(),
  ip: str("ip", 64),
  userAgent: str("user_agent", 300),
  createdAt: createdAt(),
}, (t) => [index("login_user_idx").on(t.userId, t.createdAt)]);

export const rolePermissions = mysqlTable("role_permissions", {
  id: pk(),
  role: str("role", 40).notNull(),
  resource: str("resource", 64).notNull(),
  action: str("action", 64).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("role_perm_uq").on(t.role, t.resource, t.action)]);

export const auditLogs = mysqlTable("audit_logs", {
  id: pk(),
  actorId: uid("actor_id").references(() => users.id, { onDelete: "set null" }),
  actorEmail: str("actor_email", 320),
  actorRole: str("actor_role", 40),
  action: str("action", 120).notNull(),
  resourceType: str("resource_type", 80).notNull(),
  resourceId: str("resource_id", 191),
  result: str("result", 16).notNull().default("success"),
  metadata: json("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (t) => [index("audit_created_idx").on(t.createdAt), index("audit_actor_idx").on(t.actorId)]);

export const adminInvites = mysqlTable("admin_invites", {
  id: pk(),
  email: str("email", 320).notNull(),
  role: str("role", 40).notNull(),
  status: str("status", 16).notNull().default("pending"),
  tokenHash: varchar("token_hash", { length: 64 }),
  invitedBy: uid("invited_by").references(() => users.id, { onDelete: "set null" }),
  invitedByEmail: str("invited_by_email", 320),
  expiresAt: stamp("expires_at").notNull(),
  acceptedAt: stamp("accepted_at"),
  createdAt: createdAt(),
}, (t) => [index("invite_email_idx").on(t.email)]);

export const userNotes = mysqlTable("user_notes", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  authorId: uid("author_id").references(() => users.id, { onDelete: "set null" }),
  authorEmail: str("author_email", 320),
  note: text("note").notNull(),
  createdAt: createdAt(),
}, (t) => [index("notes_user_idx").on(t.userId, t.createdAt)]);

export const userActivityDays = mysqlTable("user_activity_days", {
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  day: day("day").notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.day] })]);

export const adminPreferences = mysqlTable("admin_preferences", {
  userId: uid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  preferences: json("preferences").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: updatedAt(),
});

export const adminNotificationReads = mysqlTable("admin_notification_reads", {
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  itemKey: str("item_key", 120).notNull(),
  readAt: stamp("read_at").notNull().$defaultFn(() => new Date()),
}, (t) => [primaryKey({ columns: [t.userId, t.itemKey] })]);

export const accountLoginMethods = mysqlTable("account_login_methods", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: str("kind", 16).notNull(),
  value: str("value", 191).notNull(),
  isVerified: boolean("is_verified").notNull().default(false),
  isPrimary: boolean("is_primary").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("login_method_uq").on(t.kind, t.value)]);

/* ═══════════ محتوای سایت ═══════════ */

export const siteSettings = mysqlTable("site_settings", {
  key: str("key", 64).primaryKey(),
  value: json("value").$type<Record<string, unknown>>().notNull().default({}),
  isPublic: boolean("is_public").notNull().default(false),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});

export const categories = mysqlTable("categories", {
  id: pk(),
  slug: str("slug", 120).notNull(),
  name: str("name", 160).notNull(),
  kind: str("kind", 24).notNull(),
  sortOrder: int("sort_order").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("categories_slug_uq").on(t.slug), index("categories_kind_idx").on(t.kind, t.sortOrder)]);

export const pages = mysqlTable("pages", {
  id: pk(),
  slug: str("slug", 90).notNull(),
  title: str("title", 240).notNull(),
  content: text("content").notNull(),
  metaDescription: text("meta_description"),
  seoTitle: str("seo_title", 240),
  socialImageUrl: text("social_image_url"),
  status: str("status", 24).notNull().default("draft"),
  publishedAt: stamp("published_at"),
  sortOrder: int("sort_order").notNull().default(0),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("pages_slug_uq").on(t.slug), index("pages_status_idx").on(t.status, t.sortOrder)]);

export const siteSections = mysqlTable("site_sections", {
  id: pk(),
  key: str("key", 60).notNull(),
  name: str("name", 160).notNull(),
  config: json("config").$type<Record<string, unknown>>().notNull().default({}),
  draftConfig: json("draft_config").$type<Record<string, unknown>>().notNull().default({}),
  status: str("status", 24).notNull().default("draft"),
  sortOrder: int("sort_order").notNull().default(0),
  publishedAt: stamp("published_at"),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("sections_key_uq").on(t.key)]);

export const siteNavigation = mysqlTable("site_navigation", {
  id: pk(),
  location: str("location", 32).notNull(),
  label: str("label", 60).notNull(),
  href: str("href", 300).notNull(),
  icon: str("icon", 40),
  sortOrder: int("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  openInNewTab: boolean("open_in_new_tab").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("nav_location_idx").on(t.location, t.sortOrder)]);

export const magazines = mysqlTable("magazines", {
  id: pk(),
  slug: str("slug", 90).notNull(),
  title: str("title", 240).notNull(),
  issueNumber: str("issue_number", 40),
  description: text("description"),
  coverUrl: text("cover_url"),
  coverAlt: str("cover_alt", 240),
  pdfUrl: text("pdf_url"),
  publisher: str("publisher", 160),
  status: str("status", 24).notNull().default("draft"),
  publishedAt: stamp("published_at"),
  seoTitle: str("seo_title", 240),
  seoDescription: text("seo_description"),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("magazines_slug_uq").on(t.slug), index("magazines_status_idx").on(t.status)]);

export const articles = mysqlTable("articles", {
  id: pk(),
  slug: str("slug", 90).notNull(),
  title: str("title", 240).notNull(),
  excerpt: text("excerpt"),
  body: text("body"),
  authorName: str("author_name", 160),
  categoryId: uid("category_id").references(() => categories.id, { onDelete: "set null" }),
  magazineId: uid("magazine_id").references(() => magazines.id, { onDelete: "set null" }),
  coverUrl: text("cover_url"),
  coverAlt: str("cover_alt", 240),
  tags: json("tags").$type<string[]>().notNull().default([]),
  status: str("status", 24).notNull().default("draft"),
  reviewStatus: str("review_status", 24).notNull().default("pending"),
  publishedAt: stamp("published_at"),
  seoTitle: str("seo_title", 240),
  seoDescription: text("seo_description"),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("articles_slug_uq").on(t.slug), index("articles_status_idx").on(t.status, t.publishedAt)]);

export const books = mysqlTable("books", {
  id: pk(),
  slug: str("slug", 90).notNull(),
  title: str("title", 240).notNull(),
  author: str("author", 200),
  description: text("description"),
  coverUrl: text("cover_url"),
  coverAlt: str("cover_alt", 240),
  publisher: str("publisher", 160),
  publishedYear: int("published_year"),
  isbn: str("isbn", 32),
  categoryId: uid("category_id").references(() => categories.id, { onDelete: "set null" }),
  status: str("status", 24).notNull().default("draft"),
  publishedAt: stamp("published_at"),
  resourceUrl: text("resource_url"),
  resourceIsPublic: boolean("resource_is_public").notNull().default(false),
  seoTitle: str("seo_title", 240),
  seoDescription: text("seo_description"),
  createdBy: uid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("books_slug_uq").on(t.slug), index("books_status_idx").on(t.status)]);

export const media = mysqlTable("media", {
  id: pk(),
  bucket: str("bucket", 40).notNull().default("site-media"),
  storagePath: str("storage_path", 400).notNull(),
  publicUrl: text("public_url"),
  title: str("title", 240),
  altText: str("alt_text", 300),
  mimeType: str("mime_type", 120).notNull(),
  kind: str("kind", 24).notNull().default("image"),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull().default(0),
  width: int("width"),
  height: int("height"),
  contentHash: varchar("content_hash", { length: 64 }),
  isPublic: boolean("is_public").notNull().default(true),
  uploadedBy: uid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("media_path_uq").on(t.bucket, t.storagePath), index("media_hash_idx").on(t.contentHash), index("media_kind_idx").on(t.kind, t.createdAt)]);

export const testimonials = mysqlTable("testimonials", {
  id: pk(),
  userId: uid("user_id").references(() => users.id, { onDelete: "set null" }),
  displayName: str("display_name", 80).notNull(),
  body: text("body").notNull(),
  rating: smallint("rating"),
  accountKind: str("account_kind", 32),
  avatarUrl: text("avatar_url"),
  status: str("status", 24).notNull().default("pending"),
  sortOrder: int("sort_order").notNull().default(0),
  adminNote: text("admin_note"),
  publishedAt: stamp("published_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("testimonials_status_idx").on(t.status, t.sortOrder)]);

export const contentRequests = mysqlTable("content_requests", {
  id: pk(),
  userId: uid("user_id").references(() => users.id, { onDelete: "set null" }),
  title: str("title", 200).notNull(),
  kind: str("kind", 24).notNull(),
  note: text("note"),
  sourceQuery: str("source_query", 240),
  status: str("status", 24).notNull().default("new"),
  adminNote: text("admin_note"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("content_req_status_idx").on(t.status, t.createdAt)]);

export const serviceSettings = mysqlTable("service_settings", {
  id: pk(),
  name: str("name", 120).notNull(),
  provider: str("provider", 60).notNull(),
  model: str("model", 120),
  isEnabled: boolean("is_enabled").notNull().default(false),
  config: json("config").$type<Record<string, unknown>>().notNull().default({}),
  secretName: str("secret_name", 120),
  lastCheckAt: stamp("last_check_at"),
  lastCheckStatus: str("last_check_status", 24),
  lastError: text("last_error"),
  monthlyCapIrr: int("monthly_cap_irr"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("service_name_uq").on(t.name)]);

export const notifications = mysqlTable("notifications", {
  id: pk(),
  userId: uid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: str("kind", 40).notNull(),
  title: str("title", 160).notNull(),
  body: str("body", 600).notNull(),
  link: str("link", 300),
  relatedId: uid("related_id"),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index("notif_user_idx").on(t.userId, t.isRead, t.createdAt)]);

export { double, json, text, int, boolean, varchar, mysqlTable, index, uniqueIndex, smallint, bigint, primaryKey };
