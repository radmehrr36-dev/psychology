import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck, MessageSquare, X } from "lucide-react";
import { supabase } from "./supabase";
import { useAuth } from "./auth";
import { cn } from "../utils/cn";

export interface AppNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

interface IslandItem extends AppNotification {
  islandId: number;
  collapsed: boolean;
}

interface NotifyCtx {
  notifications: AppNotification[];
  unread: number;
  loading: boolean;
  connected: boolean;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  pushLocal: (title: string, body: string, link?: string | null) => void;
}

const Ctx = createContext<NotifyCtx | null>(null);

/** مقصد اعلان متناسب با پنل کاربر (متخصص ← مسیرهای /pro) */
export function resolveLink(link: string, isPro: boolean): string {
  if (!link.startsWith("/")) return "/";
  if (!isPro) return link;
  if (link.startsWith("/account/messages")) return link.replace("/account/messages", "/pro/messages");
  if (link.startsWith("/account/sessions")) return "/pro/sessions";
  return link;
}

/** نرمال‌سازی ردیف جدول notifications (پشتیبانی از is_read یا read_at) */
function normalize(row: Record<string, unknown>): AppNotification {
  return {
    id: String(row.id),
    kind: String(row.kind ?? row.type ?? "system"),
    title: String(row.title ?? ""),
    body: String(row.body ?? row.message ?? ""),
    link: (row.link ?? row.target_url ?? null) as string | null,
    is_read: row.is_read === true || Boolean(row.read_at),
    created_at: String(row.created_at ?? new Date().toISOString()),
  };
}

async function fetchList(userId: string): Promise<AppNotification[]> {
  if (!supabase) return [];
  // RLS: کاربر فقط اعلان‌های خودش را می‌بیند؛ فیلتر صریح هم اعمال می‌شود
  const { data, error } = await supabase.from("notifications").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(30);
  if (error) return [];
  return ((data ?? []) as Array<Record<string, unknown>>).map(normalize);
}

async function persistRead(filter: { id?: string; userId: string }) {
  if (!supabase) return;
  const build = (patch: Record<string, unknown>) => {
    let q = supabase!.from("notifications").update(patch).eq("user_id", filter.userId);
    if (filter.id) q = q.eq("id", filter.id);
    return q;
  };
  const { error } = await build({ is_read: true });
  if (error && /is_read|column/i.test(error.message)) await build({ read_at: new Date().toISOString() });
}

/** نگاشت دسته‌ی اعلان به کلید تنظیمات notification_prefs */
function prefKeyFor(kind: string): string {
  if (kind === "message") return "message";
  if (kind.startsWith("session")) return "session";
  if (kind.startsWith("plan") || kind === "test_assigned") return "plan";
  return "in_app";
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { session, isPsychologist, profile } = useAuth();
  const prefsRef = useRef<Record<string, boolean>>({});
  const proRef = useRef(false);
  proRef.current = isPsychologist;
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [islands, setIslands] = useState<IslandItem[]>([]);
  const islandSeq = useRef(0);
  const seenRef = useRef<Set<string>>(new Set());
  const mutedRef = useRef<number>(0);

  const refresh = useCallback(async () => {
    if (!session) {
      setNotifications([]);
      setLoading(false);
      return;
    }
    const list = await fetchList(session.user.id);
    setNotifications(list);
    setLoading(false);
  }, [session]);

  // تنظیمات اعلان کاربر از notification_prefs پروفایل
  useEffect(() => {
    if (!supabase || !session?.user.id) return;
    void supabase.from("profiles").select("notification_prefs").eq("id", session.user.id).maybeSingle().then(({ data }) => {
      const p = (data as { notification_prefs?: Record<string, boolean> } | null)?.notification_prefs;
      prefsRef.current = p && typeof p === "object" ? p : {};
    });
  }, [session?.user.id, profile?.updated_at]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const showIsland = useCallback((n: AppNotification) => {
    if (Date.now() < mutedRef.current) return;
    const prefs = prefsRef.current;
    if (prefs.in_app === false) return;
    if (prefs[prefKeyFor(n.kind)] === false) return;
    if (seenRef.current.has(n.id)) return;
    seenRef.current.add(n.id);
    const id = ++islandSeq.current;
    setIslands((prev) => [...prev.slice(-2), { ...n, islandId: id, collapsed: true }]);
    window.setTimeout(() => {
      setIslands((prev) => prev.map((x) => (x.islandId === id ? { ...x, collapsed: false } : x)));
    }, 900);
    window.setTimeout(() => {
      setIslands((prev) => prev.filter((x) => x.islandId !== id));
    }, 9000);
  }, []);

  // Realtime: اعلان‌های جدید + پیام/جلسه (بدون polling)
  useEffect(() => {
    if (!supabase || !session?.user.id) return;
    const uid = session.user.id;
    const ch = supabase
      .channel(`notify:${uid}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` }, (payload) => {
        const row = normalize(payload.new as Record<string, unknown>);
        setNotifications((prev) => (prev.some((x) => x.id === row.id) ? prev : [row, ...prev].slice(0, 30)));
        showIsland(row);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` }, (payload) => {
        const row = normalize(payload.new as Record<string, unknown>);
        setNotifications((prev) => prev.map((x) => (x.id === row.id ? row : x)));
      })
      .subscribe((status) => setConnected(status === "SUBSCRIBED"));
    return () => {
      void supabase!.removeChannel(ch);
      setConnected(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id, showIsland, refresh]);

  // پس از بازگشت اتصال: بازیابی پیام‌های ازدست‌رفته
  useEffect(() => {
    if (connected) void refresh();
  }, [connected, refresh]);

  const pushLocal = useCallback(
    (title: string, body: string, link?: string | null) => {
      const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      showIsland({ id, kind: "system", title, body, link: link ?? null, is_read: false, created_at: new Date().toISOString() });
    },
    [showIsland]
  );
  const pushLocalRef = useRef(pushLocal);
  pushLocalRef.current = pushLocal;

  const markRead = useCallback(async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    if (!session?.user.id || id.startsWith("local-")) return;
    await persistRead({ id, userId: session.user.id });
  }, [session?.user.id]);

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    if (!session?.user.id) return;
    await persistRead({ userId: session.user.id });
  }, [session?.user.id]);

  const openIsland = useCallback(
    (item: IslandItem) => {
      setIslands((prev) => prev.filter((x) => x.islandId !== item.islandId));
      if (!item.id.startsWith("local-")) void markRead(item.id);
      if (item.link) navigate(resolveLink(item.link, proRef.current));
    },
    [markRead, navigate]
  );

  const value = useMemo<NotifyCtx>(
    () => ({
      notifications,
      unread: notifications.filter((n) => !n.is_read).length,
      loading,
      connected,
      refresh,
      markRead,
      markAllRead,
      pushLocal,
    }),
    [notifications, loading, connected, refresh, markRead, markAllRead, pushLocal]
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {/* ── اعلان شناور بالا-وسط با الهام از Dynamic Island ── */}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-3 z-[90] flex flex-col items-center gap-2 px-3 sm:top-5">
        {islands.map((item) => (
          <div
            key={item.islandId}
            className={cn(
              "pointer-events-auto w-full max-w-[26rem] cursor-pointer overflow-hidden rounded-[1.4rem] border border-white/70 bg-[#10294a]/92 text-white shadow-[0_18px_44px_-14px_rgba(16,41,74,0.55)] backdrop-blur-md transition-all duration-500",
              item.collapsed ? "max-h-14" : "max-h-44"
            )}
            onClick={() => openIsland(item)}
            role="alert"
          >
            <div className="flex items-center gap-3 px-4 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/12">
                {item.kind === "message" ? <MessageSquare className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-extrabold">{item.title}</span>
                {!item.collapsed && <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-6 text-white/85">{item.body}</span>}
                {item.collapsed && <span className="block text-[11.5px] text-white/70">برای مشاهده لمس کنید</span>}
              </span>
              <button
                type="button"
                aria-label="بستن اعلان"
                onClick={(e) => {
                  e.stopPropagation();
                  setIslands((prev) => prev.filter((x) => x.islandId !== item.islandId));
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {!item.collapsed && (
              <div className="flex items-center justify-between border-t border-white/10 px-4 py-2 text-[11.5px] text-white/75">
                <span>برای ورود به بخش مرتبط لمس کنید</span>
                <span className="inline-flex items-center gap-1">
                  <CheckCheck className="h-3 w-3" /> خوانده می‌شود
                </span>
              </div>
            )}
          </div>
        ))}
        {islands.length > 0 && (
          <button
            type="button"
            onClick={() => {
              mutedRef.current = Date.now() + 10 * 60 * 1000;
              setIslands([]);
            }}
            className="pointer-events-auto rounded-full bg-white/85 px-3 py-1 text-[11.5px] font-bold text-ink shadow-chip"
          >
            بی‌صدا برای ۱۰ دقیقه
          </button>
        )}
      </div>
    </Ctx.Provider>
  );
}

export function useNotifications(): NotifyCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useNotifications باید داخل NotificationProvider استفاده شود.");
  return v;
}
