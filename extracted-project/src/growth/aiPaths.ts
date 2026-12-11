import { supabase } from "../lib/supabase";
import type { DraftStep } from "./logic";

/**
 * مسیرهای شخصی کاربر (پیشنهاد AI + ویرایش و تأیید خود کاربر).
 * این مسیرها از «مسیر رسمی مشاور» و «مسیرهای استاندارد سایت» جدا هستند و AI هرگز آن‌ها را تغییر نمی‌دهد.
 * حالت remote: جدول user_ai_paths (RLS: فقط مالک) — ساختار پیشنهادی در
 *   supabase/proposed/20270115000000_assistant_growth_interpretation.sql
 * حالت memory: تا وقتی جدول ساخته نشده، مسیر فقط در حافظه‌ی همین نشست می‌ماند.
 */
export interface AiPathRow {
  id: string;
  title: string;
  goal: string | null;
  reason: string | null;
  status: "draft" | "approved" | "archived";
  minutes_per_day: number | null;
  review_at: string | null;
  steps: DraftStep[];
  interview: Record<string, unknown>;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

const COLS = "id,title,goal,reason,status,minutes_per_day,review_at,steps,interview,approved_at,created_at,updated_at";
let mode: "remote" | "memory" | null = null;
const mem = new Map<string, AiPathRow>();

export function resetAiPaths() {
  mode = null;
  mem.clear();
}

export async function aiPathsMode(): Promise<"remote" | "memory"> {
  if (mode) return mode;
  if (!supabase) return (mode = "memory");
  const { error } = await supabase.from("user_ai_paths").select("id").limit(1);
  mode = error ? "memory" : "remote";
  return mode;
}

export async function listAiPaths(): Promise<AiPathRow[]> {
  const m = await aiPathsMode();
  if (m === "remote" && supabase) {
    const { data, error } = await supabase.from("user_ai_paths").select(COLS).neq("status", "archived").order("updated_at", { ascending: false }).limit(30);
    return error ? [] : ((data ?? []) as unknown as AiPathRow[]);
  }
  return [...mem.values()].filter((r) => r.status !== "archived").sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function getAiPath(id: string): Promise<AiPathRow | null> {
  const m = await aiPathsMode();
  if (m === "remote" && supabase) {
    const { data, error } = await supabase.from("user_ai_paths").select(COLS).eq("id", id).maybeSingle();
    return error ? null : ((data as unknown as AiPathRow) ?? null);
  }
  return mem.get(id) ?? null;
}

export async function saveAiPath(userId: string, row: AiPathRow): Promise<{ ok: boolean; message?: string }> {
  const next = { ...row, updated_at: new Date().toISOString() };
  const m = await aiPathsMode();
  if (m === "remote" && supabase) {
    const { error } = await supabase.from("user_ai_paths").upsert(
      {
        id: next.id, user_id: userId, title: next.title, goal: next.goal, reason: next.reason, status: next.status,
        minutes_per_day: next.minutes_per_day, review_at: next.review_at, steps: next.steps, interview: next.interview, approved_at: next.approved_at,
      },
      { onConflict: "id" }
    );
    if (error) return { ok: false, message: "ذخیره‌ی مسیر ناموفق بود. اتصال را بررسی و دوباره تلاش کنید." };
    return { ok: true };
  }
  mem.set(next.id, next);
  return { ok: true };
}

export async function archiveAiPath(id: string): Promise<boolean> {
  const m = await aiPathsMode();
  if (m === "remote" && supabase) {
    const { error } = await supabase.from("user_ai_paths").update({ status: "archived" }).eq("id", id);
    return !error;
  }
  const cur = mem.get(id);
  if (cur) mem.set(id, { ...cur, status: "archived" });
  return true;
}
