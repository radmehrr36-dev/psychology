import { useCallback, useState } from "react";
import { Globe, Mail, MessageSquareText, Send } from "lucide-react";
import type { ComponentType } from "react";
import { Link } from "react-router-dom";
import { Logo } from "./Logo";
import { Modal } from "./Modal";
import { SupportForm } from "./SupportForm";
import { WaveEdge } from "./WaveEdge";
import { useNavigation, type SocialIcon } from "../lib/navigation";

function InstagramIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

function LinkedinIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4V8h4v2.5A5 5 0 0 0 11 8z" />
      <rect width="4" height="12" x="2" y="9" rx="1" />
      <circle cx="4" cy="4" r="2" />
    </svg>
  );
}

function XIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M4 4l16 16M20 4L4 20" />
    </svg>
  );
}

function WhatsappIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M3 21l1.6-4.7A8.5 8.5 0 1 1 8 19.4L3 21z" />
      <path d="M9 9.5c.2 2.4 2.1 4.3 4.5 4.5l1.2-1.2 2 1-.6 1.9c-4.1.4-8.4-3.9-8-8L10 7l1 2-1.2 1.2" />
    </svg>
  );
}

function YoutubeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="2.5" y="5" width="19" height="14" rx="4" />
      <path d="M10 9l5 3-5 3z" fill="currentColor" stroke="none" />
    </svg>
  );
}

const socialIcons: Record<SocialIcon, ComponentType<{ className?: string }>> = {
  instagram: InstagramIcon,
  telegram: Send,
  linkedin: LinkedinIcon,
  x: XIcon,
  youtube: YoutubeIcon,
  whatsapp: WhatsappIcon,
  mail: Mail,
  globe: Globe,
};

const legalDocs = {
  privacy: {
    title: "حریم خصوصی",
    body: "آریاسازه حریم خصوصی کاربران را از اولویت‌های اصلی می‌داند. داده‌های آزمون، مسیرها و گفت‌وگوهای شما با مشاور با سیاست‌های دقیق Row Level Security و کنترل‌های سرور نگهداری می‌شوند و هرگز بدون اطلاع‌رسانی صریح با شخص ثالث به اشتراک گذاشته نمی‌شوند.",
  },
  terms: {
    title: "قوانین و مقررات",
    body: "محتوای آریاسازه شامل آزمون‌ها، گزارش‌ها و تمرین‌ها، جهت خودشناسی و رشد فردی و همراهی تخصصی روان‌شناسی ارائه می‌شود و در موارد اورژانسی جایگزین فوریت‌های درمانی نیست.",
  },
};

export function Footer() {
  const { byLocation, footer } = useNavigation();
  const footerNav = byLocation("footer_primary");
  const contentNav = byLocation("footer_content");
  const socials = byLocation("social");
  const [doc, setDoc] = useState<keyof typeof legalDocs | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  const close = useCallback(() => setDoc(null), []);

  return (
    <footer id="about" className="relative bg-gradient-to-b from-[#f0f7ff] via-white to-sky-50/60 scroll-mt-20">
      <WaveEdge from="rgba(240, 247, 255, 0.95)" />
      <div className="relative z-[2] mx-auto max-w-[80rem] px-4 pb-14 pt-24 sm:px-6 md:pt-28 lg:px-8">
        <div className="grid gap-10 md:grid-cols-12">
          {/* ستون برند و پشتیبانی */}
          <div className="md:col-span-5">
            <Logo />
            <p className="mt-5 max-w-sm text-[14.5px] leading-7 text-body">{footer.about}</p>
            {footer.email && (
              <a href={`mailto:${footer.email}`} className="mt-4 inline-flex min-h-10 items-center gap-2 text-[14px] font-bold text-[#0284c7] transition-colors hover:text-ink">
                <Mail className="h-4 w-4" />
                <span dir="ltr">{footer.email}</span>
              </a>
            )}
            {footer.showSupportButton && (
              <button
                type="button"
                onClick={() => setSupportOpen(true)}
                className="btn-secondary mt-3 min-h-10 px-4 text-[13.5px]"
              >
                <MessageSquareText className="h-4 w-4" />
                ارسال پیام به پشتیبانی
              </button>
            )}
          </div>

          {/* ستون بخش‌های سایت */}
          <nav className="md:col-span-3" aria-label="ناوبری فوتر">
            <p className="mb-4 text-[15px] font-extrabold text-ink">بخش‌های سایت</p>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-2.5">
              {footerNav.map((item) => (
                <li key={item.id}>
                  {item.href.startsWith("/") && !item.href.includes("#") ? (
                    <Link to={item.href} className="inline-flex min-h-9 items-center text-[14px] font-semibold text-body transition-colors hover:text-[#0284c7]">{item.label}</Link>
                  ) : (
                    <a href={item.href} target={item.open_in_new_tab ? "_blank" : undefined} rel={item.open_in_new_tab ? "noreferrer" : undefined} className="inline-flex min-h-9 items-center text-[14px] font-semibold text-body transition-colors hover:text-[#0284c7]">{item.label}</a>
                  )}
                </li>
              ))}
            </ul>
          </nav>

          {/* ستون کتابخانه و محتوا */}
          <nav className="md:col-span-4" aria-label="محتوا و کتابخانه">
            <p className="mb-4 text-[15px] font-extrabold text-ink">محتوا و یادگیری</p>
            <ul className="space-y-2.5">
              {contentNav.map((item) => (
                <li key={item.id}>
                  {item.href.startsWith("/") && !item.href.includes("#") ? (
                    <Link to={item.href} className="inline-flex min-h-9 items-center text-[14px] font-semibold text-body transition-colors hover:text-[#0284c7]">{item.label}</Link>
                  ) : (
                    <a href={item.href} target={item.open_in_new_tab ? "_blank" : undefined} rel={item.open_in_new_tab ? "noreferrer" : undefined} className="inline-flex min-h-9 items-center text-[14px] font-semibold text-body transition-colors hover:text-[#0284c7]">{item.label}</a>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        </div>

        {/* شبکه‌های اجتماعی و کپی‌رایت */}
        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-sky-100 pt-8 text-[13px] text-body">
          <p>{footer.copyright || "© ۲۰۲۶ آریاسازه — تمام حقوق محفوظ است."}</p>

          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setDoc("privacy")} className="text-body hover:text-[#0284c7]">حریم خصوصی</button>
            <span className="text-sky-300">·</span>
            <button type="button" onClick={() => setDoc("terms")} className="text-body hover:text-[#0284c7]">قوانین و مقررات</button>
          </div>

          {socials.length > 0 && (
            <div className="flex items-center gap-2">
              {socials.map((s) => {
                const IconComponent = socialIcons[(s.icon as SocialIcon) ?? "globe"] ?? Globe;
                return (
                  <a
                    key={s.id}
                    href={s.href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={s.label}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-200/60 bg-white/80 text-[#0284c7] shadow-xs transition-colors hover:bg-sky-50 hover:text-[#0369a1]"
                  >
                    <IconComponent className="h-4 w-4" />
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <Modal open={Boolean(doc)} onClose={close} title={doc ? legalDocs[doc].title : ""}>
        {doc && <p className="text-[14.5px] leading-8 text-body">{legalDocs[doc].body}</p>}
      </Modal>

      <SupportForm open={supportOpen} onClose={() => setSupportOpen(false)} />
    </footer>
  );
}
