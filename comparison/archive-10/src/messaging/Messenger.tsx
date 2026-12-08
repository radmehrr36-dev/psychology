import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCheck, ImagePlus, Loader2, MessageSquare, Paperclip, Radio, RefreshCw, Search, Send, UserRound } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { proRpc, dateTimeFa, faNum, type ClientSummary, type ClientCareOverview } from "../pro/api";
import { ATTACHMENT_ACCEPT, AttachmentView, uploadAndSendAttachment } from "./attachments";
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
  body: string | null;
  read_at: string | null;
  created_at: string;
  attachment_path?: string | null;
  attachment_kind?: string | null;
}

const MSG_COLUMNS = "id,relationship_id,sender_user_id,sender_kind,body,read_at,created_at,attachment_path,attachment_kind";
const MSG_COLUMNS_BASE = "id,relationship_id,sender_user_id,sender_kind,body,read_at,created_at";

function renderBody(body: string) {
  const urlRe = /(https?:\/\/[^\s)]+)/g;
  const parts = body.split(urlRe);
  const isImg = (u: string) => /\.(png|jpe?g|gif|webp|bmp|svg)(\?|$)/i.test(u);
  return parts.map((p, i) => {
    if (!urlRe.test(p)) return <span key={i}>{p}</span>;
    urlRe.lastIndex = 0;
    return isImg(p) ? (
      <span key={i} className="my-1 block">
        <img src={p} alt="پیوست تصویر" loading="lazy" className="max-h-56 max-w-full rounded-xl border border-ink/10" />
        <a href={p} target="_blank" rel="noreferrer" className="mt-1 block text-[12px] font-bold underline opacity-80">مشاهده‌ی تصویر در اندازه‌ی کامل</a>
      </span>
    ) : (
      <a key={i} href={p} target="_blank" rel="noreferrer" className="font-bold underline [overflow-wrap:anywhere]">{p}</a>
    );
  });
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
  const hadDrop = useRef(false);

  const loadConvs = useCallback(async () => {
    setLoadingConvs(true);
    if (mode === "pro") {
      const res = await proRpc<ClientSummary[]>("pro_list_clients", { p_search: "", p_status: "active" });
      if (res.error) setError(res.error);
      else {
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
      if (res.error) setError(res.error);
      else {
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

  const markRead = useCallback(
    async (relId: string) => {
      await proRpc("mark_counselor_messages_read", { p_relationship_id: relId });
      setConvs((prev) => prev.map((c) => (c.id === relId ? { ...c, unread: 0 } : c)));
    },
    []
  );

  const reloadMsgs = useCallback(
    async (relId: string) => {
      if (!supabase) return;
      const q = (cols: string) => supabase!.from("counselor_messages").select(cols).eq("relationship_id", relId).order("created_at", { ascending: true }).limit(300);
      let { data, error: err } = await q(MSG_COLUMNS);
      if (err && /column|schema cache/i.test(err.message)) ({ data, error: err } = await q(MSG_COLUMNS_BASE));
      if (err) return;
      const list = (data ?? []) as unknown as Msg[];
      // حذف تکراری + حفظ ترتیب
      const map = new Map(list.map((m) => [m.id, m]));
      setMessages([...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at)));
      if (myId && list.some((m) => m.sender_user_id !== myId && !m.read_at)) void markRead(relId);
    },
    [myId, markRead]
  );

  // Realtime زنده — بدون polling دوره‌ای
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
      .channel(`msg:${selectedId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "counselor_messages", filter: `relationship_id=eq.${selectedId}` }, (payload) => {
        const row = payload.new as Msg;
        if (!row?.id) return;
        setMessages((prev) => (prev.some((m) => m.id === row.id) ? prev : [...prev, row].sort((a, b) => a.created_at.localeCompare(b.created_at))));
        if (myId && row.sender_user_id !== myId && !row.read_at) void markRead(selectedId);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "counselor_messages", filter: `relationship_id=eq.${selectedId}` }, (payload) => {
        const row = payload.new as Msg;
        if (!row?.id) return;
        setMessages((prev) => prev.map((m) => (m.id === row.id ? { ...m, read_at: row.read_at } : m)));
      })
      .subscribe((status) => {
        if (cancelled) return;
        const ok = status === "SUBSCRIBED";
        setLive(ok);
        // پس از قطع و وصل مجدد کانال: بازیابی پیام‌های ازدست‌رفته (بدون polling)
        if (ok && hadDrop.current) {
          hadDrop.current = false;
          void reloadMsgs(selectedId);
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") hadDrop.current = true;
      });
    const onOnline = () => void reloadMsgs(selectedId);
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      void supabase!.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, selectedId]);

  const select = (id: string) => {
    setSelectedId(id);
    setParams(id ? { rel: id } : {}, { replace: true });
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || sending || !selectedId) return;
    setSending(true);
    setSendErr(null);
    const res = await proRpc<string>("send_counselor_message", { p_relationship_id: selectedId, p_body: body });
    setSending(false);
    if (res.error) return setSendErr(res.error);
    setText("");
    await reloadMsgs(selectedId);
  };

  const uploadAndSend = async (file: File) => {
    if (!selectedId || !myId) return;
    setUploading(true);
    setSendErr(null);
    const caption = text.trim();
    const r = await uploadAndSendAttachment(selectedId, myId, file, caption);
    setUploading(false);
    if (!r.ok) return setSendErr(r.message ?? "ارسال فایل ناموفق بود.");
    if (caption) setText("");
    await reloadMsgs(selectedId);
  };

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return convs;
    return convs.filter((c) => c.peerName.includes(q));
  }, [convs, query]);

  const active = convs.find((c) => c.id === selectedId) ?? null;
  const totalUnread = convs.reduce((s, c) => s + c.unread, 0);
  const online = (lastSeen: string | null) => lastSeen && Date.now() - new Date(lastSeen).getTime() < 5 * 60 * 1000;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-1">پیام‌رسان اختصاصی</p>
          <h1 className="section-title">گفت‌وگوهای {mode === "pro" ? "مراجعان" : "مشاور"}{totalUnread > 0 ? ` · ${faNum(totalUnread)} خوانده‌نشده` : ""}</h1>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold", live ? "bg-[#e7f5f0] text-[#256b5e]" : "bg-[#fdf3e0] text-[#8a5a14]")} aria-live="polite">
          <Radio className="h-3.5 w-3.5" />{live ? "اتصال زنده برقرار است" : "اتصال زنده قطع است — در حال اتصال مجدد؛ پس از اتصال، پیام‌های ازدست‌رفته بازیابی می‌شوند"}
        </span>
      </header>

      {error && <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-3 text-[14px] font-semibold text-[#8f322d]">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* فهرست گفت‌وگوها */}
        <aside className="card-glass p-3 lg:col-span-4" aria-label="فهرست گفت‌وگوها">
          <div className="search mb-2">
            <Search className="h-4 w-4 shrink-0 text-fog" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جست‌وجوی گفت‌وگو…" aria-label="جست‌وجوی گفت‌وگو" />
          </div>
          {loadingConvs ? (
            <p className="flex items-center gap-2 px-2 py-8 text-[14px] text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت گفت‌وگوها…</p>
          ) : filtered.length === 0 ? (
            <div className="px-2 py-10 text-center">
              <MessageSquare className="mx-auto mb-2 h-6 w-6 text-fog" />
              <p className="text-[14px] font-bold text-ink">گفت‌وگویی یافت نشد</p>
              <p className="mt-1 text-[13px] text-body">{mode === "pro" ? "پس از فعال‌شدن ارتباط با مراجع، گفت‌وگو اینجا نمایش داده می‌شود." : "پس از اتصال به مشاور، گفت‌وگو اینجا نمایش داده می‌شود."}</p>
            </div>
          ) : (
            <ul className="max-h-[32rem] space-y-1.5 overflow-y-auto">
              {filtered.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => select(c.id)}
                    className={cn("flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-right transition-colors", selectedId === c.id ? "bg-ink text-white shadow-soft" : "hover:bg-cream")}
                    aria-current={selectedId === c.id}
                  >
                    <span className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-steel/12 font-black text-steel-deep">
                      {c.peerAvatar ? <img src={c.peerAvatar} alt="" className="h-full w-full object-cover" /> : c.peerName.slice(0, 1)}
                      {online(c.lastSeen) && <span className="absolute bottom-0 left-0 h-3 w-3 rounded-full border-2 border-white bg-[#2f8d7c]" title="آنلاین" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14.5px] font-bold">{c.peerName}</span>
                      <span className={cn("block text-[12px]", selectedId === c.id ? "text-white/75" : "text-fog")}>{online(c.lastSeen) ? "آنلاین" : c.unread > 0 ? `${faNum(c.unread)} پیام خوانده‌نشده` : "گفت‌وگو"}</span>
                    </span>
                    {c.unread > 0 && <span className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-black", selectedId === c.id ? "bg-white text-ink" : "bg-[#fbeceb] text-[#a33a34]")}>{faNum(c.unread)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {/* پنجره گفت‌وگو */}
        <section className="card-glass flex min-h-[30rem] flex-col p-4 lg:col-span-8" aria-label="پنجره گفت‌وگو">
          {!active ? (
            <div className="m-auto py-16 text-center">
              <MessageSquare className="mx-auto mb-2 h-7 w-7 text-fog" />
              <p className="font-bold text-ink">یک گفت‌وگو انتخاب کنید</p>
            </div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-ink/8 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-steel/12 font-black text-steel-deep">
                    {active.peerAvatar ? <img src={active.peerAvatar} alt="" className="h-full w-full object-cover" /> : active.peerName.slice(0, 1)}
                  </span>
                  <div>
                    <h2 className="text-[15.5px] font-extrabold text-ink">{active.peerName}</h2>
                    <p className="text-[12px] text-body">{online(active.lastSeen) ? "آنلاین" : "گفت‌وگوی امن و خصوصی"}</p>
                  </div>
                </div>
                <button type="button" onClick={() => void reloadMsgs(active.id)} className="btn-secondary min-h-9 px-3.5 text-[12.5px]" title="به‌روزرسانی دستی">
                  <RefreshCw className="h-3.5 w-3.5" />به‌روزرسانی
                </button>
              </div>

              <div className="flex max-h-[26rem] min-h-[18rem] flex-1 flex-col gap-3 overflow-y-auto rounded-2xl border border-ink/8 bg-white/60 p-4" role="log" aria-label={`گفت‌وگو با ${active.peerName}`}>
                {loadingMsgs ? (
                  <p className="flex items-center gap-2 text-[14px] text-body"><Loader2 className="h-4 w-4 animate-spin" />دریافت پیام‌ها…</p>
                ) : messages.length === 0 ? (
                  <p className="m-auto py-8 text-center text-[14px] text-body">هنوز پیامی ثبت نشده است. اولین پیام را ارسال کنید.</p>
                ) : (
                  messages.map((m) => {
                    if (m.sender_kind === "system") {
                      return <p key={m.id} className="mx-auto rounded-full bg-ink/5 px-4 py-1 text-center text-[12.5px] font-semibold text-body">{m.body ?? ""}</p>;
                    }
                    const mine = m.sender_user_id === myId;
                    return (
                      <div key={m.id} className={cn("flex max-w-[85%] flex-col gap-1 sm:max-w-[75%]", mine ? "self-start" : "self-end")}>
                        <span className="flex items-center gap-1.5 text-[12px] font-bold text-body"><UserRound className="h-3 w-3" />{mine ? "شما" : active.peerName}</span>
                        <div className={cn("whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-[14.5px] leading-7 [overflow-wrap:anywhere]", mine ? "bg-ink text-white shadow-soft" : "border border-ink/8 bg-white text-ink shadow-chip")}>
                          {m.attachment_path && <AttachmentView path={m.attachment_path} kind={m.attachment_kind ?? null} mine={mine} />}
                          {m.body ? renderBody(m.body) : null}
                        </div>
                        <span className="flex items-center gap-1.5 text-[11.5px] text-fog">
                          {dateTimeFa(m.created_at)}
                          {mine && m.read_at && <span className="inline-flex items-center gap-0.5 font-bold text-steel-deep"><CheckCheck className="h-3.5 w-3.5" />خوانده شد</span>}
                          {mine && !m.read_at && <span>· تحویل سرور شد</span>}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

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
                      placeholder="پیام خود را بنویسید… (Ctrl + Enter برای ارسال)"
                      className="input min-h-14 flex-1 py-3 leading-7"
                      aria-label="متن پیام"
                    />
                    <input ref={fileRef} type="file" accept={ATTACHMENT_ACCEPT} className="hidden" aria-label="انتخاب فایل" onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void uploadAndSend(f);
                    }} />
                    <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} title="ارسال تصویر یا فایل" aria-label="ارسال تصویر یا فایل" className="btn-secondary h-14 w-12 shrink-0 !px-0">
                      {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
                    </button>
                    <button type="submit" disabled={sending || !text.trim()} className="btn-primary h-14 w-14 shrink-0 !px-0" aria-label="ارسال پیام">
                      {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                    </button>
                  </div>
                  <p className="flex items-center justify-between text-[11.5px] text-fog">
                    <span className="inline-flex items-center gap-1"><ImagePlus className="h-3 w-3" />پیوست خصوصی: تصویر، PDF، TXT یا Word تا ۸ مگابایت (متن نوشته‌شده به‌عنوان توضیح فایل ارسال می‌شود)</span>
                    <span>{text.length.toLocaleString("fa-IR")} / ۵٬۰۰۰</span>
                  </p>
                  {sendErr && <p role="alert" className="rounded-2xl bg-[#fbeceb] px-4 py-2.5 text-[13.5px] font-semibold text-[#8f322d]">{sendErr}</p>}
                </form>
              ) : (
                <p className="mt-3 rounded-2xl bg-cream px-4 py-3 text-[13.5px] text-body">ارسال پیام در حال حاضر مجاز نیست (ارتباط فعال نیست یا مجوز پیام‌رسانی غیرفعال شده است).</p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
