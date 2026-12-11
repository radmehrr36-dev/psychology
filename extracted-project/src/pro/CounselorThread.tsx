import { useCallback, useEffect, useState } from "react";
import { CheckCheck, Loader2, LockKeyhole, Radio, UserRound } from "lucide-react";
import { Composer, JumpToLatest, useStickToBottom } from "../design/Composer";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { cn } from "../utils/cn";
import { dateTimeFa, proError, proRpc, type CounselorMessage } from "./api";
import { ProNotice } from "./ui";
import { AttachmentView } from "../messaging/attachments";

export function CounselorThread({
  relationshipId,
  mode,
  canSend,
  peerName,
  onRead,
}: {
  relationshipId: string;
  mode: "psychologist" | "client";
  canSend: boolean;
  peerName: string;
  onRead?: () => void;
}) {
  const { session } = useAuth();
  const [messages, setMessages] = useState<CounselorMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState<string | null>(null);
  const { ref: logRef, showJump, jump } = useStickToBottom([messages.length, relationshipId]);

  const merge = useCallback((incoming: CounselorMessage[]) => {
    setMessages((prev) => {
      const map = new Map(prev.map((m) => [m.id, m]));
      for (const m of incoming) map.set(m.id, m);
      return [...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
  }, []);

  const markRead = useCallback(async () => {
    await proRpc("mark_counselor_messages_read", { p_relationship_id: relationshipId });
    onRead?.();
  }, [relationshipId, onRead]);

  const reload = useCallback(async () => {
    if (!supabase || !relationshipId) return;
    const { data, error: err } = await supabase
      .from("counselor_messages")
      .select("*")
      .eq("relationship_id", relationshipId)
      .order("created_at", { ascending: true })
      .limit(200);
    if (err) {
      setError(proError(err));
      return;
    }
    setError(null);
    const list = (data ?? []) as CounselorMessage[];
    setMessages(list);
    if (session?.user.id && list.some((m) => m.sender_user_id !== session.user.id && !m.read_at)) {
      void markRead();
    }
  }, [relationshipId, session?.user.id, markRead]);

  useEffect(() => {
    setMessages([]);
    setLoading(true);
    setLive(false);
    let cancelled = false;
    void reload().finally(() => {
      if (!cancelled) setLoading(false);
    });
    if (!supabase) return;
    const channel = supabase
      .channel(`pro-chat:${relationshipId}:${Math.random().toString(36).slice(2, 7)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "counselor_messages", filter: `relationship_id=eq.${relationshipId}` },
        (payload) => {
          const row = (payload.new ?? null) as CounselorMessage | null;
          if (row?.id) {
            merge([row]);
            if (session?.user.id && row.sender_user_id !== session.user.id && !row.read_at) {
              void markRead();
            }
          }
        }
      )
      .subscribe((status) => {
        if (!cancelled) setLive(status === "SUBSCRIBED");
      });
    return () => {
      cancelled = true;
      void supabase!.removeChannel(channel);
    };
  }, [relationshipId, reload, merge, session?.user.id, markRead]);

  // بدون polling: پس از بازگشت اتصال اینترنت یا کانال Realtime، پیام‌های ازدست‌رفته بازیابی می‌شوند
  useEffect(() => {
    const onOnline = () => void reload();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [reload]);
  useEffect(() => {
    if (live) void reload();
  }, [live, reload]);

  const sendText = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setSendErr(null);
    const res = await proRpc<string>("send_counselor_message", { p_relationship_id: relationshipId, p_body: body });
    setSending(false);
    if (res.error) return setSendErr(res.error);
    setText("");
    await reload();
  };

  return (
    <div className="ds-chatframe">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-body">
        <span className="inline-flex items-center gap-1.5 font-semibold" aria-live="polite">
          <Radio className={cn("h-3.5 w-3.5", live ? "text-[#2f8d7c]" : "text-fog")} />
          {live ? "به‌روزرسانی زنده فعال است" : "در حال اتصال زنده…"}
        </span>
        {mode === "psychologist" && (
          <span className="inline-flex items-center gap-1 rounded-full bg-mist px-2.5 py-0.5 text-[12px] font-semibold text-body">
            <LockKeyhole className="h-3 w-3" />
            گفت‌وگوی مستقیم با مراجع (جدا از یادداشت‌های خصوصی)
          </span>
        )}
      </div>

      <div ref={logRef} className="ds-chatframe__log max-h-[28rem] min-h-[12rem] gap-3 rounded-2xl border border-ink/8 bg-white/60 p-4 sm:min-h-[16rem]" role="log" aria-label="گفت‌وگو">
        {loading ? (
          <p className="flex items-center gap-2 text-[14px] text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت پیام‌ها…</p>
        ) : error ? (
          <ProNotice tone="error">{error}</ProNotice>
        ) : messages.length === 0 ? (
          <p className="my-auto py-8 text-center text-[14px] text-body">هنوز پیامی ثبت نشده است. اولین پیام را ارسال کنید.</p>
        ) : (
          messages.map((m) => {
            if (m.sender_kind === "system") {
              return (
                <p key={m.id} className="mx-auto rounded-full bg-ink/5 px-4 py-1 text-center text-[12.5px] font-semibold text-body">
                  {m.body}
                </p>
              );
            }
            const mine = mode === m.sender_kind;
            return (
              <div key={m.id} className={cn("flex max-w-[85%] flex-col gap-1 sm:max-w-[75%]", mine ? "self-start" : "self-end")}>
                <span className="flex items-center gap-1.5 text-[12px] font-bold text-body">
                  <UserRound className="h-3 w-3" />
                  {mine ? "شما" : peerName}
                </span>
                <p
                  className={cn(
                    "whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-[14.5px] leading-7 [overflow-wrap:anywhere]",
                    mine ? "bg-steel-deep text-white shadow-soft" : "border border-ink/8 bg-white text-ink shadow-chip"
                  )}
                >
                  {(m as CounselorMessage & { attachment_path?: string | null; attachment_kind?: string | null }).attachment_path && (
                    <AttachmentView path={String((m as CounselorMessage & { attachment_path?: string }).attachment_path)} kind={(m as CounselorMessage & { attachment_kind?: string | null }).attachment_kind ?? null} mine={mine} />
                  )}
                  {m.body}
                </p>
                <span className="flex items-center gap-1.5 text-[11.5px] text-fog">
                  {dateTimeFa(m.created_at)}
                  {mine && m.read_at && (
                    <span className="inline-flex items-center gap-0.5 text-steel-deep" title="خوانده‌شده">
                      <CheckCheck className="h-3.5 w-3.5" />
                      خوانده شد
                    </span>
                  )}
                </span>
              </div>
            );
          })
        )}
        <JumpToLatest visible={showJump} onJump={jump} />
      </div>

      {canSend ? (
        <div className="ds-chatframe__foot space-y-2">
          {sendErr && <ProNotice tone="error">{sendErr}</ProNotice>}
          <Composer value={text} onChange={(v) => setText(v.slice(0, 5000))} onSubmit={sendText} placeholder="پیام خود را بنویسید…" busy={sending} ariaLabel="متن پیام" />
        </div>
      ) : (
        <div className="mt-3">
          <ProNotice tone="info">ارسال پیام در حال حاضر مجاز نیست (ارتباط فعال نیست یا مجوز پیام‌رسانی غیرفعال شده است).</ProNotice>
        </div>
      )}
    </div>
  );
}
