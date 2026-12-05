import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, Check, MessageSquare, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { cn } from "../utils/cn";

export interface PlatformNotification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string | null;
  data: Record<string, unknown>;
  target_url: string | null;
  is_read: boolean;
  created_at: string;
}

interface ToastItem {
  id: string;
  notification: PlatformNotification;
  phase: "enter" | "open" | "closing";
}

const AUTO_CLOSE_MS = 5200;
const OPEN_DELAY_MS = 180;

function kindIcon(type: string) {
  if (type.includes("message")) return <MessageSquare className="h-4 w-4" />;
  return <Bell className="h-4 w-4" />;
}

export function NotificationIslandProvider() {
  const { session } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [items, setItems] = useState<ToastItem[]>([]);
  const [muted, setMuted] = useState(false);
  const timers = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, phase: "closing" } : i)));
    window.setTimeout(() => setItems((prev) => prev.filter((i) => i.id !== id)), 260);
  }, []);

  const push = useCallback((n: PlatformNotification) => {
    if (muted) return;
    // اگر کاربر همین مقصد را باز کرده، اعلان مزاحم نشان نده
    if (n.target_url && location.pathname === n.target_url) return;
    setItems((prev) => {
      if (prev.some((p) => p.notification.id === n.id)) return prev;
      const next = [...prev.slice(-2), { id: n.id, notification: n, phase: "enter" as const }];
      return next;
    });
    window.setTimeout(() => {
      setItems((prev) => prev.map((i) => (i.id === n.id && i.phase === "enter" ? { ...i, phase: "open" } : i)));
    }, OPEN_DELAY_MS);
    const t = window.setTimeout(() => dismiss(n.id), AUTO_CLOSE_MS);
    timers.current.set(n.id, t);
  }, [dismiss, location.pathname, muted]);

  const markRead = useCallback(async (id: string) => {
    if (!supabase) return;
    await supabase.from("platform_notifications").update({ is_read: true, read_at: new Date().toISOString() }).eq("id", id);
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client || !session?.user?.id) return;
    let cancelled = false;
    const channel = client
      .channel(`notif:${session.user.id}:${Math.random().toString(36).slice(2, 7)}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "platform_notifications", filter: `user_id=eq.${session.user.id}` },
        (payload) => {
          if (cancelled) return;
          const row = payload.new as PlatformNotification | null;
          if (row?.id) push(row);
        }
      )
      .subscribe();
    return () => {
      cancelled = true;
      void client.removeChannel(channel);
      timers.current.forEach((t) => window.clearTimeout(t));
      timers.current.clear();
    };
  }, [session?.user?.id, push]);

  const active = useMemo(() => items, [items]);

  if (active.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[120] flex flex-col items-center gap-2 px-3 sm:top-4" aria-live="polite">
      {active.map((item) => {
        const n = item.notification;
        const open = item.phase === "open";
        return (
          <div
            key={item.id}
            className={cn(
              "pointer-events-auto relative overflow-hidden border border-white/60 shadow-[0_18px_40px_-18px_rgba(15,30,55,0.45)] backdrop-blur-xl transition-all duration-300 ease-out",
              "bg-[linear-gradient(135deg,rgba(255,255,255,0.92),rgba(232,244,255,0.88))] text-ink",
              item.phase === "enter" && "translate-y-[-8px] scale-[0.96] opacity-0",
              item.phase === "closing" && "translate-y-[-6px] scale-[0.97] opacity-0",
              open ? "w-[min(92vw,28rem)] rounded-[1.4rem] px-4 py-3" : "w-[min(70vw,16rem)] rounded-full px-4 py-2"
            )}
            role="status"
          >
            <div className="flex items-start gap-3">
              <span className={cn("mt-0.5 flex shrink-0 items-center justify-center rounded-full bg-steel/12 text-steel", open ? "h-9 w-9" : "h-7 w-7")}>{kindIcon(n.type)}</span>
              <button
                type="button"
                className="min-w-0 flex-1 text-right"
                onClick={() => {
                  void markRead(n.id);
                  if (n.target_url) navigate(n.target_url);
                  dismiss(n.id);
                }}
              >
                <p className={cn("truncate font-extrabold text-ink", open ? "text-[13.5px]" : "text-[13px]")}>{n.title}</p>
                <p className={cn("text-body transition-all duration-300", open ? "mt-0.5 line-clamp-2 text-[12.5px] leading-6 opacity-100" : "h-0 overflow-hidden opacity-0")}>
                  {n.body || "برای مشاهده جزئیات لمس کنید."}
                </p>
              </button>
              <div className="flex shrink-0 items-center gap-1">
                {open && (
                  <button type="button" aria-label="خوانده شد" className="flex h-8 w-8 items-center justify-center rounded-full text-steel hover:bg-white/70" onClick={() => { void markRead(n.id); dismiss(n.id); }}>
                    <Check className="h-4 w-4" />
                  </button>
                )}
                <button type="button" aria-label="بستن" className="flex h-8 w-8 items-center justify-center rounded-full text-body hover:bg-white/70" onClick={() => dismiss(n.id)}>
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
      <button type="button" className="pointer-events-auto rounded-full bg-white/70 px-3 py-1 text-[11px] font-bold text-body shadow-sm backdrop-blur" onClick={() => setMuted((m) => !m)}>
        {muted ? "فعال‌سازی اعلان‌ها" : "بی‌صدا (موقت)"}
      </button>
    </div>
  );
}
