import { ArrowLeft, ChevronLeft, Clock3, FileText, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { faNum, REPORT_LABEL, type TestItem } from "../lib/content";
import { Cover, testCover } from "./ui";

/** کارت آزمون: تصویر اختصاصی · نام · توضیح · دسته · زمان · نوع گزارش · لینک شروع */
export function TestCard({ test }: { test: TestItem }) {
  return (
    <Link to={`/tests/${test.slug}`} className="lcard lcard-hover group flex items-stretch gap-4 p-3.5 sm:p-4">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 text-[12px] font-bold text-fog">
          {test.categoryName && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--c-soft)] px-2.5 py-0.5 text-[var(--c-primary-deep)]">
              <Users className="h-3.5 w-3.5" />
              {test.categoryName}
            </span>
          )}
          {test.reportType && (
            <span className="inline-flex items-center gap-1">
              <FileText className="h-3.5 w-3.5" />
              {REPORT_LABEL[test.reportType] ?? "گزارش"}
            </span>
          )}
        </div>
        <h3 className="line-clamp-2x mt-2 text-[16px] font-extrabold leading-7 text-ink">{test.title}</h3>
        {test.description && <p className="line-clamp-2x mt-1 text-[13px] leading-6 text-body">{test.description}</p>}
        <div className="mt-auto flex items-center justify-between gap-3 pt-3 text-[12.5px] font-semibold text-body">
          {test.duration ? (
            <span className="inline-flex items-center gap-1.5">
              <Clock3 className="h-4 w-4 text-steel" />
              {faNum(test.duration)} دقیقه
            </span>
          ) : (
            <span />
          )}
          <span className="inline-flex items-center gap-1 text-[var(--c-primary-deep)]">
            جزئیات و شروع
            <ChevronLeft className="h-4 w-4" />
          </span>
        </div>
      </div>
      <div className="relative shrink-0">
        <Cover src={testCover(test.slug, test.coverUrl)} alt="" className="h-full w-[5.5rem] rounded-[var(--radius-xl)] sm:w-28" />
        <span className="absolute -left-3 bottom-3 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--c-line)] bg-white text-[var(--c-primary-deep)] shadow-[var(--shadow-card)] transition-transform duration-200 group-hover:-translate-x-0.5">
          <ArrowLeft className="h-4 w-4" />
        </span>
      </div>
    </Link>
  );
}

export function TestCardSkeleton() {
  return <div className="adm-skeleton h-36 rounded-[var(--radius-2xl)]" />;
}
