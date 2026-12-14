import { useState } from "react";
import { History, Square, Volume2, VolumeX } from "lucide-react";
import { useAssistant } from "./AssistantProvider";
import { AssistantChat, AssistantHistory } from "./AssistantChat";
import { cn } from "../utils/cn";

/**
 * صفحه‌ی اختصاصی دستیار (نمای بزرگ). همان وضعیت و مکالمه‌ی دستیار شناور را نمایش می‌دهد؛
 * خروج از این صفحه نه مکالمه را پاک می‌کند و نه اتصال Live را می‌بندد.
 */
export function AssistantPage() {
  const a = useAssistant();
  const [showHistory, setShowHistory] = useState(false);
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="section-label mb-1">دستیار هوشمند آریاسازه</p>
          <h1 className="text-[1.6rem] font-extrabold leading-tight text-ink">گفت‌وگو و انجام کارهای واقعی سایت</h1>
          <p className="mt-1 max-w-2xl text-[13.5px] leading-7 text-body">دستیار در همه‌ی صفحات از دکمه‌ی شناور هم در دسترس است و مکالمه با جابه‌جایی بین صفحات حفظ می‌شود. پاسخ همیشه متنی است؛ پخش صدا اختیاری است.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setShowHistory((v) => !v)} aria-pressed={showHistory} className="ds-btn ds-btn--secondary ds-btn--sm lg:hidden">
            <History className="h-4 w-4" aria-hidden="true" />
            تاریخچه
          </button>
          <button type="button" onClick={() => a.setVoice(!a.voice)} aria-pressed={a.voice} className="ds-btn ds-btn--secondary ds-btn--sm" title="پخش صدای واقعی Gemini">
            {a.voice ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
            {a.voice ? "صدا روشن" : "صدا خاموش"}
          </button>
          {a.voice && (
            <button type="button" onClick={a.stopAudio} className="ds-btn ds-btn--secondary ds-btn--sm ds-btn--icon" aria-label="توقف پخش صدا">
              <Square className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-12">
        <aside className={cn("ds-card max-h-[60dvh] overflow-y-auto p-3 lg:col-span-4 lg:block lg:max-h-[min(46rem,calc(100dvh-13rem))] xl:col-span-3", showHistory ? "block" : "hidden")} aria-label="تاریخچه‌ی مکالمات">
          <AssistantHistory onPicked={() => setShowHistory(false)} />
        </aside>
        <section className="ds-card flex h-[min(46rem,calc(100dvh-15rem))] min-h-[24rem] flex-col overflow-hidden lg:col-span-8 lg:h-[min(46rem,calc(100dvh-13rem))] xl:col-span-9" aria-label="گفت‌وگو">
          <AssistantChat />
        </section>
      </div>
    </div>
  );
}
