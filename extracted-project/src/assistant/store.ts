import { supabase } from "../lib/supabase";

/**
 * ذخیره‌ی مکالمات دستیار و گفت‌وگوهای وابسته به نتیجه‌ی آزمون.
 * حالت remote: جدول‌های assistant_conversations / assistant_messages (RLS: فقط مالک) —
 *   ساختار پیشنهادی در supabase/proposed/20270115000000_assistant_growth_interpretation.sql
 * حالت memory: اگر جدول‌ها هنوز در Supabase ساخته نشده باشند، مکالمه فقط در حافظه‌ی همین نشست می‌ماند
 *   (عمداً در LocalStorage ذخیره نمی‌شود؛ محتوای گفت‌وگو می‌تواند حساس باشد).
 */
export type ConversationKind = "assistant" | "test_result";
export type PersistenceMode = "remote" | "memory";

export interface Conversation {
  id: string;
  kind: ConversationKind;
  context_id: string | null;
  title: string;
  payload: Record<string, unknown>;
  archived_at: string | null;
  last_message_at: string;
  created_at: string;
}

export interface StoredMessage {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  body: string;
  meta: Record<string, unknown>;
  created_at: string;
}

const CONV_COLS = "id,kind,context_id,title,payload,archived_at,last_message_at,created_at";
const MSG_COLS = "id,conversation_id,role,body,meta,created_at";

let mode: PersistenceMode | null = null;
let modeUser: string | null = null;
const memConversations = new Map<string, Conversation>();
const memMessages = new Map<string, StoredMessage[]>();

export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function resetStore() {
  mode = null;
  modeUser = null;
  memConversations.clear();
  memMessages.clear();
}

/** یک‌بار برای هر کاربر: آیا جدول‌های مکالمه در دیتابیس در دسترس‌اند؟ */
export async function detectPersistence(userId: string): Promise<PersistenceMode> {
  if (mode && modeUser === userId) return mode;
  resetStore();
  modeUser = userId;
  if (!supabase) return (mode = "memory");
  const { error } = await supabase.from("assistant_conversations").select("id").limit(1);
  mode = error ? "memory" : "remote";
  return mode;
}

const remote = () => (mode === "remote" && supabase ? supabase : null);

export async function listConversations(kind: ConversationKind): Promise<Conversation[]> {
  const db = remote();
  if (db && modeUser) {
    const { data, error } = await db
      .from("assistant_conversations")
      .select(CONV_COLS)
      .eq("user_id", modeUser)
      .eq("kind", kind)
      .is("archived_at", null)
      .order("last_message_at", { ascending: false })
      .limit(60);
    return error ? [] : ((data ?? []) as unknown as Conversation[]);
  }
  return [...memConversations.values()].filter((c) => c.kind === kind && !c.archived_at).sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));
}

export async function findByContext(kind: ConversationKind, contextId: string): Promise<Conversation | null> {
  const db = remote();
  if (db && modeUser) {
    const { data, error } = await db.from("assistant_conversations").select(CONV_COLS).eq("user_id", modeUser).eq("kind", kind).eq("context_id", contextId).order("created_at", { ascending: false }).limit(1);
    return error ? null : (((data ?? [])[0] as unknown as Conversation) ?? null);
  }
  return [...memConversations.values()].find((c) => c.kind === kind && c.context_id === contextId) ?? null;
}

export async function createConversation(userId: string, c: Conversation): Promise<boolean> {
  memConversations.set(c.id, c);
  const db = remote();
  if (!db) return true;
  const { error } = await db.from("assistant_conversations").insert({ id: c.id, user_id: userId, kind: c.kind, context_id: c.context_id, title: c.title, payload: c.payload });
  return !error;
}

export async function patchConversation(id: string, patch: Partial<Pick<Conversation, "title" | "payload" | "archived_at" | "last_message_at">>): Promise<boolean> {
  const cur = memConversations.get(id);
  if (cur) memConversations.set(id, { ...cur, ...patch });
  const db = remote();
  if (!db) return true;
  const { error } = await db.from("assistant_conversations").update(patch).eq("id", id);
  return !error;
}

export async function removeConversation(id: string): Promise<boolean> {
  memConversations.delete(id);
  memMessages.delete(id);
  const db = remote();
  if (!db) return true;
  const { error } = await db.from("assistant_conversations").delete().eq("id", id);
  return !error;
}

export async function listMessages(conversationId: string): Promise<StoredMessage[]> {
  const db = remote();
  if (db) {
    const { data, error } = await db.from("assistant_messages").select(MSG_COLS).eq("conversation_id", conversationId).order("created_at", { ascending: true }).limit(400);
    return error ? [] : ((data ?? []) as unknown as StoredMessage[]);
  }
  return [...(memMessages.get(conversationId) ?? [])];
}

export async function addMessage(userId: string, m: StoredMessage): Promise<boolean> {
  const list = memMessages.get(m.conversation_id) ?? [];
  if (!list.some((x) => x.id === m.id)) list.push(m);
  memMessages.set(m.conversation_id, list);
  const conv = memConversations.get(m.conversation_id);
  if (conv) memConversations.set(conv.id, { ...conv, last_message_at: m.created_at });
  const db = remote();
  if (!db) return true;
  const { error } = await db.from("assistant_messages").insert({ id: m.id, conversation_id: m.conversation_id, user_id: userId, role: m.role, body: m.body.slice(0, 20000), meta: m.meta });
  return !error;
}

export async function patchMessageMeta(conversationId: string, id: string, meta: Record<string, unknown>): Promise<boolean> {
  const list = memMessages.get(conversationId);
  if (list) memMessages.set(conversationId, list.map((x) => (x.id === id ? { ...x, meta } : x)));
  const db = remote();
  if (!db) return true;
  const { error } = await db.from("assistant_messages").update({ meta }).eq("id", id);
  return !error;
}
