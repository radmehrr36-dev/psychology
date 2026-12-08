import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MessageSquare } from "lucide-react";
import { cn } from "../utils/cn";
import { faNum, proRpc, type ClientSummary } from "./api";
import { ProCard, ProNotice, ProSpinner } from "./ui";
import { CounselorThread } from "./CounselorThread";
import { PsychologistGateNotice, usePsychologistProfile } from "./usePsychologistGate";

export function ProMessagesPage() {
  const { row, loading: gateLoading } = usePsychologistProfile();
  const verified = row?.verification_status === "verified";
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!verified) {
      setLoading(false);
      return;
    }
    const res = await proRpc<ClientSummary[]>("pro_list_clients", { p_search: "", p_status: "active" });
    if (res.error) setError(res.error);
    else {
      setError(null);
      const list = res.data ?? [];
      setClients(list);
      setSelectedId((cur) => (cur && list.some((x) => x.id === cur) ? cur : list[0]?.id ?? null));
    }
    setLoading(false);
  }, [verified]);

  useEffect(() => {
    if (!gateLoading) void load();
  }, [gateLoading, load]);

  if (gateLoading) return <ProSpinner />;
  if (!verified) return <PsychologistGateNotice row={row} loading={false} />;

  const active = clients.find((c) => c.id === selectedId) ?? null;

  return (
    <div className="space-y-5">
      <header>
        <p className="section-label mb-1">ارتباط دوطرفه</p>
        <h1 className="section-title">پیام‌های مراجعان</h1>
        <p className="mt-1 text-[14.5px] leading-7 text-body">گفت‌وگوی امن و مستقیم با مراجعان متصل. این پیام‌ها کاملاً از یادداشت‌های خصوصی شما جدا هستند.</p>
      </header>

      {error && <ProNotice tone="error">{error}</ProNotice>}
      {loading ? (
        <ProSpinner label="دریافت گفت‌وگوها…" />
      ) : clients.length === 0 ? (
        <ProCard className="py-12 text-center">
          <MessageSquare className="mx-auto mb-2 h-7 w-7 text-steel-deep" />
          <p className="font-bold text-ink">هنوز مراجع فعالی برای گفت‌وگو ندارید</p>
          <Link to="/pro/clients" className="btn-primary mt-4 min-h-10 bg-steel-deep px-5 text-[14px]">مدیریت مراجعان</Link>
        </ProCard>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <ProCard className="p-3 lg:col-span-4">
            <p className="mb-2 px-2 text-[13px] font-bold text-fog">مراجعان فعال</p>
            <ul className="space-y-1.5">
              {clients.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-right transition-colors",
                      selectedId === c.id ? "bg-steel-deep text-white shadow-soft" : "bg-cream/60 text-ink hover:bg-cream"
                    )}
                  >
                    <span className="truncate font-bold">{c.client_name}</span>
                    {c.unread_messages_count > 0 && (
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-extrabold", selectedId === c.id ? "bg-white text-steel-deep" : "bg-[#fbeceb] text-[#a33a34]")}>
                        {faNum(c.unread_messages_count)}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </ProCard>

          <ProCard className="lg:col-span-8">
            {active ? (
              <>
                <div className="mb-3 flex items-center justify-between gap-2 border-b border-ink/8 pb-3">
                  <h2 className="text-lg font-semibold text-ink">{active.client_name}</h2>
                  <Link to={`/pro/clients/${active.id}`} className="text-[13px] font-bold text-steel-deep">باز کردن پرونده</Link>
                </div>
                <CounselorThread
                  relationshipId={active.id}
                  mode="psychologist"
                  canSend={Boolean(active.scopes?.messaging)}
                  peerName={active.client_name}
                  onRead={() => void load()}
                />
              </>
            ) : null}
          </ProCard>
        </div>
      )}
    </div>
  );
}
