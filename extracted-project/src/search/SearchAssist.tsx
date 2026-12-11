import { Sparkles } from "lucide-react";
import { useAssistant, type SearchKind } from "../assistant/AssistantProvider";

/**
 * وقتی جست‌وجوی عادی و قطعی سایت نتیجه‌ای نداشت، به‌جای بن‌بست،
 * پیشنهاد کمک دستیار نمایش داده می‌شود. دستیار با ابزار جست‌وجوی واقعی سایت
 * (نه دانش عمومی خودش) موارد مشابه را بررسی می‌کند.
 */
export function SearchAssist({ query, kind, label }: { query: string; kind: SearchKind; label: string }) {
  const a = useAssistant();
  const q = query.trim();
  if (!q) return null;
  return (
    <div className="card-glass mt-4 flex flex-wrap items-center justify-between gap-3 p-5" role="status">
      <div className="flex min-w-0 items-start gap-3">
        <span className="ds-fab__orb !h-10 !w-10 shrink-0" aria-hidden="true">
          <Sparkles className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[14.5px] font-extrabold text-ink">نتیجه‌ای برای «{q}» پیدا نشد</p>
          <p className="mt-0.5 text-[13px] leading-6 text-body">
            می‌خواهید دستیار هوشمند عبارت شما را دقیق‌تر در {label} بررسی کند؟ در صورت نبود محتوا، می‌توانید پیشنهاد ثبت آن را بدهید.
          </p>
        </div>
      </div>
      <button type="button" onClick={() => a.openWithSearch(q, kind)} className="ds-btn ds-btn--primary ds-btn--sm">
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        بررسی با دستیار هوشمند
      </button>
    </div>
  );
}
