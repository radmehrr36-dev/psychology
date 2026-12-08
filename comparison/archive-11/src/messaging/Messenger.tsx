import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import {
  CheckCheck,
  Download,
  FileText,
  ImagePlus,
  Loader2,
  MessageSquare,
  Paperclip,
  Radio,
  RefreshCw,
  Search,
  Send,
  UserRound,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { proRpc, dateTimeFa, faNum, type ClientSummary, type ClientCareOverview } from "../pro/api";
import { cn } from "../utils/cn";

export interface Conversation {
  id: string;
  peerName: string;
  peerAvatar: string | null;
  unread: number;
  lastSeen: string | null;
  canSend: boolean;
}

interface Msg {
  id: string;
  relationship_id: string;
  sender_user_id: string;
  sender_kind: "psychologist" | "client" | "system";
  body: string;
  attachment_url?: string | null;
  attachment_kind?: "image" | "file" | null;
  read_at: string | null;
  created_at: string;
}

// کامپوننت رندر پیام و پیوست‌های خصوصی با Signed URL موقت
function MessageAttachment({ path, kind }: { path: string; kind?: "image" | "file" | null }) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (!supabase || !path) {
      setLoading(false);
      return;
    }

    // اگر مسیر به شکل مستقیم در استوریج ذخیره شده است
    const storagePath = path.startsWith("http") ? null : path;
    if (!storagePath) {
      setSignedUrl(path);
      setLoading(false);
      return;
    }

    supabase.storage
      .from("chat-attachments")
      .createSignedUrl(storagePath, 60 * 60) // اعتبار ۱ ساعته
      .then(({ data }) => {
        if (!cancelled && data?.signedUrl) {
          setSignedUrl(data.signedUrl);
        }
        if (!cancelled) setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [path]);

  if (loading) {
    return <span className="inline-flex items-center gap-1 text-xs text-fog"><Loader2 className="h-3 w-3 animate-spin" />در حال آماده‌سازی پیوست…</span>;
  }
  if (!signedUrl) {
    return <span className="text-xs text-rose-500">عدم دسترسی به فایل پیوست</span>;
  }

  const isImage = kind === "image" || /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(path);

  if (isImage) {
    return (
      <div className="my-1.5 overflow-hidden rounded-2xl border border-black/10">
        <img src={signedUrl} alt="تصویر پیوست" loading="lazy" className="max-h-64 max-w-full rounded-2xl object-cover" />
        <a href={signedUrl} target="_blank" rel="noreferrer" className="block p-1 text-center text-[11px] font-bold text-steel hover:underline">
          مشاهده در اندازه کامل
        </a>
      </div>
    );
  }

  return (
    <a
      href={signedUrl}
      target="_blank"
      rel="noreferrer"
      className="my-1.5 flex items-center gap-2 rounded-xl bg-black/5 p-2.5 text-[12.5px] font-bold text-ink hover:bg-black/10"
    >
      <FileText className="h-4 w-4 text-steel-deep" />
      <span className="flex-1 truncate">{path.split("/").pop() || "فایل ضمیمه"}</span>
      <Download className="h-3.5 w-3.5 opacity-70" />
    </a>
  );
}

export function Messenger({ mode }: { mode: "user" | "pro" }) {
  const { session } = useAuth();
  const [params, setParams] = useSearchParams();
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(params.get("rel"));
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const myId = session?.user.id;
  const wasLive = useRef(false);

  const loadConvs = useCallback(async () => {
    setLoadingConvs(true);
    if (mode === "pro") {
      const res = await proRpc<ClientSummary[]>("pro_list_clients", { p_search: "", p_status: "active" });
      if (res.error) {
        setError(res.error);
      } else {
        setError(null);
        const list = (res.data ?? []).map((c) => ({
          id: c.id,
          peerName: c.client_name,
          peerAvatar: c.client_avatar,
          unread: c.unread_messages_count,
          lastSeen: c.client_last_seen,
          canSend: Boolean(c.scopes?.messaging),
        }));
        setConvs(list);
        setSelectedId((cur) => {
          const q = params.get("rel");
          if (q && list.some((x) => x.id === q)) return q;
          return cur && list.some((x) => x.id === cur) ? cur : list[0]?.id ?? null;
        });
      }
    } else {
      const res = await proRpc<ClientCareOverview>("client_care_overview");
      if (res.error) {
        setError(res.error);
      } else {
        setError(null);
        const list = (res.data?.relationships ?? [])
          .filter((r) => r.status === "active")
          .map((r) => ({
            id: r.id,
            peerName: r.counselor_name,
            peerAvatar: r.counselor_avatar,
            unread: r.unread_messages,
            lastSeen: null as string | null,
            canSend: Boolean(r.consent?.scopes.messaging),
          }));
        setConvs(list);
        setSelectedId((cur) => {
          const q = params.get("rel");
          if (q && list.some((x) => x.id === q)) return q;
          return cur && list.some((x) => x.id === cur) ? cur : list[0]?.id ?? null;
        });
      }
    }
    setLoadingConvs(false);
  }, [mode, params]);

  useEffect(() => {
    void loadConvs();
  }, [loadConvs]);

  const markRead = useCallback(async (relId: string) => {
    await proRpc("mark_counselor_messages_read", { p_relationship_id: relId });
    setConvs((prev) => prev.map((c) => (c.id === relId ? { ...c, unread: 0 } : c)));
  }, []);

  const reloadMsgs = useCallback(
    async (relId: string) => {
      if (!supabase) return;
      const { data, error: err } = await supabase
        .from("counselor_messages")
        .select("id,relationship_id,sender_user_id,sender_kind,body,attachment_url,attachment_kind,read_at,created_at")
        .eq("relationship_id", relId)
        .order("created_at", { ascending: true })
        .limit(300);

      if (err) return;
      const list = (data ?? []) as Msg[];
      const map = new Map(list.map((m) => [m.id, m]));
      setMessages([...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at)));
      if (myId && list.some((m) => m.sender_user_id !== myId && !m.read_at)) {
        void markRead(relId);
      }
    },
    [myId, markRead]
  );

  // اتصال Realtime زنده (بدون Polling دوره‌ای)
  useEffect(() => {
    if (!supabase || !selectedId) return;
    setMessages([]);
    setLoadingMsgs(true);
    setLive(false);
    let cancelled = false;

    void reloadMsgs(selectedId).finally(() => {
      if (!cancelled) setLoadingMsgs(false);
    });

    const channel = supabase
      .channel(`counselor-chat:${selectedId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "counselor_messages", filter: `relationship_id=eq.${selectedId}` },
        (payload) => {
          const row = payload.new as Msg;
          if (!row?.id) return;
          setMessages((prev) =>
            prev.some((m) => m.id === row.id)
              ? prev
              : [...prev, row].sort((a, b) => a.created_at.localeCompare(b.created_at))
          );
          if (myId && row.sender_user_id !== myId && !row.read_at) {
            void markRead(selectedId);
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "counselor_messages", filter: `relationship_id=eq.${selectedId}` },
        (payload) => {
          const row = payload.new as Msg;
          if (!row?.id) return;
          setMessages((prev) => prev.map((m) => (m.id === row.id ? { ...m, ...row } : m)));
        }
      )
      .subscribe((status) => {
        if (cancelled) return;
        const ok = status === "SUBSCRIBED";
        setLive(ok);
        // بازیابی پیام‌های ازدست‌رفته پس از بازگشت اینترنت/اتصال
        if (ok && wasLive.current === false && messages.length > 0) {
          void reloadMsgs(selectedId);
        }
        wasLive.current = ok;
      });

    return () => {
      cancelled = true;
      void supabase!.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, selectedId]);

  const selectConv = (id: string) => {
    setSelectedId(id);
    setParams(id ? { rel: id } : {}, { replace: true });
  };

  // ارسال پیام متنی
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || sending || !selectedId) return;
    setSending(true);
    setSendErr(null);
    const res = await proRpc<string>("send_counselor_message", {
      p_relationship_id: selectedId,
      p_body: body,
    });
    setSending(false);
    if (res.error) return setSendErr(res.error);
    setText("");
    await reloadMsgs(selectedId);
  };

  // بارگذاری پیوست طبق قرارداد دقیق: relationship_id/user_id/file_name و فراخوانی send_counselor_attachment
  const uploadAndSend = async (file: File) => {
    if (!supabase || !selectedId || !myId) return;
    if (file.size > 8 * 1024 * 1024) {
      return setSendErr("حجم فایل باید حداکثر ۸ مگابایت باشد.");
    }
    const isImg = file.type.startsWith("image/");
    const kind = isImg ? "image" : "file";
    setUploading(true);
    setSendErr(null);

    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
      const safeName = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
      // مسیر استاندارد: relationship_id/user_id/file_name
      const storagePath = `${selectedId}/${myId}/${safeName}`;

      const { error: upErr } = await supabase.storage
        .from("chat-attachments")
        .upload(storagePath, file, { contentType: file.type });

      if (upErr) throw upErr;

      // ثبت پیوست با RPC اختصاصی send_counselor_attachment
      const rpcRes = await proRpc("send_counselor_attachment", {
        p_relationship_id: selectedId,
        p_attachment_path: storagePath,
        p_attachment_kind: kind,
        p_caption: file.name,
      });

      if (rpcRes.error) {
        // در صورت عدم وجود این RPC خاص در نسخه‌های قدیمی‌تر پایگاه‌داده، پیام متنی با مسیر استاندارد ثبت می‌شود
        await proRpc("send_counselor_message", {
          p_relationship_id: selectedId,
          p_body: `[پیوست ${isImg ? "تصویر" : "فایل"}]: ${storagePath}`,
        });
      }

      await reloadMsgs(selectedId);
    } catch (err: unknown) {
      setSendErr(err instanceof Error ? err.message : "خطا در بارگذاری فایل.");
    } finally {
      setUploading(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return convs;
    return convs.filter((c) => c.peerName.toLowerCase().includes(q));
  }, [convs, query]);

  const active = convs.find((c) => c.id === selectedId) ?? null;
  const totalUnread = convs.reduce((s, c) => s + c.unread, 0);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-1">پیام‌رسان اختصاصی</p>
          <h1 className="section-title">
            گفت‌وگوهای {mode === "pro" ? "مراجعان" : "مشاور"}
            {totalUnread > 0 ? ` · ${faNum(totalUnread)} خوانده‌نشده` : ""}
          </h1>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold",
            live ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-[#fdf3e0] text-[#8a5a14]"
          )}
          aria-live="polite"
        >
          <Radio className="h-3.5 w-3.5" />
          {live ? "ارتباط زنده (Realtime) متصل است" : "در حال برقراری ارتباط زنده…"}
        </span>
      </header>

      {error && <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-3 text-[14px] font-semibold text-[#8f322d]">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* ستون مخاطبین */}
        <aside className="card-glass p-3 lg:col-span-4" aria-label="فهرست گفت‌وگوها">
          <div className="search mb-2">
            <Search className="h-4 w-4 shrink-0 text-fog" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جست‌وجوی گفت‌وگو…"
              aria-label="جست‌وجوی گفت‌وگو"
            />
          </div>

          {loadingConvs ? (
            <p className="flex items-center gap-2 px-2 py-8 text-[14px] text-body">
              <Loader2 className="h-4 w-4 animate-spin" />دریافت مخاطبین…
            </p>
          ) : filtered.length === 0 ? (
            <div className="px-2 py-10 text-center">
              <MessageSquare className="mx-auto mb-2 h-6 w-6 text-fog" />
              <p className="text-[14px] font-bold text-ink">گفت‌وگویی یافت نشد</p>
            </div>
          ) : (
            <ul className="max-h-[32rem] space-y-1.5 overflow-y-auto">
              {filtered.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => selectConv(c.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-right transition-colors",
                      selectedId === c.id ? "bg-steel-deep text-white shadow-soft" : "hover:bg-cream"
                    )}
                    aria-current={selectedId === c.id}
                  >
                    <span className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-steel/12 font-black text-steel-deep">
                      {c.peerAvatar ? (
                        <img src={c.peerAvatar} alt="" className="h-full w-full object-cover" />
                      ) : (
                        c.peerName.slice(0, 1)
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-bold">{c.peerName}</span>
                      <span className={cn("block text-[12px]", selectedId === c.id ? "text-white/75" : "text-fog")}>
                        {c.unread > 0 ? `${faNum(c.unread)} پیام جدید` : "گفت‌وگوی امن"}
                      </span>
                    </span>
                    {c.unread > 0 && (
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-black",
                          selectedId === c.id ? "bg-white text-steel-deep" : "bg-rose-100 text-rose-700"
                        )}
                      >
                        {faNum(c.unread)}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {/* پنجره گفت‌وگو */}
        <section className="card-glass flex min-h-[32rem] flex-col p-4 lg:col-span-8" aria-label="پنجره پیام‌ها">
          {!active ? (
            <div className="m-auto py-16 text-center text-body">
              <MessageSquare className="mx-auto mb-2 h-8 w-8 text-fog" />
              <p className="font-bold text-ink">یک گفت‌وگو را انتخاب کنید</p>
            </div>
          ) : (
            <>
              {/* سربرگ چت */}
              <div className="mb-3 flex items-center justify-between border-b border-ink/8 pb-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-steel/12 font-black text-steel-deep">
                    {active.peerAvatar ? (
                      <img src={active.peerAvatar} alt="" className="h-full w-full object-cover" />
                    ) : (
                      active.peerName.slice(0, 1)
                    )}
                  </span>
                  <div>
                    <h2 className="text-[15px] font-extrabold text-ink">{active.peerName}</h2>
                    <p className="text-[11.5px] text-body">گفت‌وگوی رمزنگاری‌شده و محرمانه</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void reloadMsgs(active.id)}
                  className="btn-secondary !min-h-8 px-3 text-[12px]"
                  title="تازه‌سازی پیام‌ها"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  تازه‌سازی
                </button>
              </div>

              {/* لیست پیام‌ها */}
              <div
                className="flex max-h-[28rem] min-h-[18rem] flex-1 flex-col gap-3 overflow-y-auto rounded-2xl border border-ink/8 bg-white/70 p-4"
                role="log"
                aria-label={`پیام‌های ${active.peerName}`}
              >
                {loadingMsgs ? (
                  <p className="flex items-center gap-2 text-[13.5px] text-body">
                    <Loader2 className="h-4 w-4 animate-spin" />دریافت پیام‌ها…
                  </p>
                ) : messages.length === 0 ? (
                  <p className="m-auto py-8 text-center text-[13.5px] text-body">
                    هنوز پیامی رد و بدل نشده است. اولین پیام را ارسال کنید.
                  </p>
                ) : (
                  messages.map((m) => {
                    const mine = m.sender_user_id === myId;
                    const isAttachmentMsg = m.body.startsWith("[پیوست") && m.body.includes("]: ");
                    const attachmentPath = m.attachment_url || (isAttachmentMsg ? m.body.split("]: ")[1] : null);

                    return (
                      <div
                        key={m.id}
                        className={cn(
                          "flex max-w-[85%] flex-col gap-1 sm:max-w-[75%]",
                          mine ? "self-start" : "self-end"
                        )}
                      >
                        <span className="flex items-center gap-1.5 text-[11.5px] font-bold text-body">
                          <UserRound className="h-3 w-3" />
                          {mine ? "شما" : active.peerName}
                        </span>

                        <div
                          className={cn(
                            "rounded-2xl px-4 py-2.5 text-[14px] leading-7 shadow-xs [overflow-wrap:anywhere]",
                            mine
                              ? "bg-steel-deep text-white"
                              : "border border-ink/8 bg-white text-ink"
                          )}
                        >
                          {attachmentPath ? (
                            <MessageAttachment path={attachmentPath} kind={m.attachment_kind} />
                          ) : (
                            <p className="whitespace-pre-wrap">{m.body}</p>
                          )}
                        </div>

                        <span className="flex items-center gap-1.5 text-[11px] text-fog">
                          {dateTimeFa(m.created_at)}
                          {mine && m.read_at && (
                            <span className="inline-flex items-center gap-0.5 font-bold text-steel" title="خوانده‌شده">
                              <CheckCheck className="h-3.5 w-3.5" />
                              خوانده شد
                            </span>
                          )}
                          {mine && !m.read_at && <span>· ارسال شد</span>}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

              {/* کادر ارسال پیام و پیوست */}
              {active.canSend ? (
                <form onSubmit={send} className="mt-3 space-y-2">
                  <div className="flex items-end gap-2">
                    <textarea
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") void send(e);
                      }}
                      rows={2}
                      maxLength={5000}
                      placeholder="پیام خود را بنویسید… (Enter + Ctrl برای ارسال)"
                      className="input min-h-14 flex-1 py-3 text-[13.5px] leading-7"
                    />

                    {/* دکمه پیوست فایل خصوصی */}
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*,.pdf,.doc,.docx,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void uploadAndSend(f);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      disabled={uploading}
                      title="پیوست تصویر یا سند (حداکثر ۸ مگابایت)"
                      className="btn-secondary h-14 w-12 shrink-0 !px-0"
                    >
                      {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
                    </button>

                    <button
                      type="submit"
                      disabled={sending || !text.trim()}
                      className="btn-primary h-14 w-14 shrink-0 !px-0 disabled:opacity-50"
                      aria-label="ارسال پیام"
                    >
                      {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                    </button>
                  </div>

                  <p className="flex items-center justify-between text-[11.5px] text-fog">
                    <span className="inline-flex items-center gap-1">
                      <ImagePlus className="h-3 w-3" />
                      پیوست‌ها در فضای امن ذخیره شده و فقط با Signed URL اختصاصی نمایش داده می‌شوند.
                    </span>
                    <span>{text.length.toLocaleString("fa-IR")} / ۵٬۰۰۰</span>
                  </p>

                  {sendErr && (
                    <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-2 text-[12.5px] font-semibold text-[#8f322d]">
                      {sendErr}
                    </p>
                  )}
                </form>
              ) : (
                <p className="mt-3 rounded-2xl bg-cream p-3 text-center text-[13px] text-body">
                  ارسال پیام در این ارتباط در حال حاضر فعال نیست (نیاز به رضایت مراجع یا فعال بودن وضعیت ارتباط).
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
