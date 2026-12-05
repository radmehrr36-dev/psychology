import { useCallback, useState, type ComponentType } from "react";
import { Globe, Mail, MessageSquareText, Phone, MapPin, Clock3, Send } from "lucide-react";
import { Link } from "react-router-dom";
import { safeHref, useLanding } from "../lib/landing";
import { useNavigation, type NavItem, type SocialIcon } from "../lib/navigation";
import { Modal } from "./Modal";
import { SupportForm } from "./SupportForm";
import { BrandMark, SmartLink } from "./ui";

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

function NavList({ items, title }: { items: NavItem[]; title: string }) {
  if (items.length === 0) return null;
  return (
    <nav aria-label={title}>
      <p className="mb-4 text-[15px] font-extrabold text-ink">{title}</p>
      <ul className="space-y-2">
        {items.map((it) => (
          <li key={it.id}>
            <SmartLink href={it.href} className="inline-flex min-h-8 items-center text-[14px] font-semibold text-body transition-colors hover:text-[var(--c-primary-deep)]">
              {it.label}
            </SmartLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Footer() {
  const { byLocation, footer } = useNavigation();
  const { sections } = useLanding();
  const f = sections.footer;
  const [doc, setDoc] = useState<"privacy" | "terms" | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  const close = useCallback(() => setDoc(null), []);
  const socials = byLocation("social").filter((s) => safeHref(s.href));
  const supportLinks = f.supportLinks.filter((s) => safeHref(s.href));
  const contact = f.contact;

  return (
    <footer
      className="relative mt-6 overflow-hidden"
      style={{ background: "linear-gradient(180deg, rgba(240,248,255,0) 0%, rgba(244,250,255,0.88) 16%, rgba(249,252,255,0.97) 100%)" }}
    >
      {/* تزئین برگ‌های لطیف پایین راست فوتر مطابق تصویر مرجع */}
      <img
        src="/images/landing/footer-botanical.png"
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        className="pointer-events-none absolute bottom-0 right-0 z-0 hidden h-[20rem] w-auto select-none object-contain opacity-65 lg:block"
      />
      <div className="container-x relative z-[1] grid gap-10 pb-12 pt-20 md:grid-cols-2 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <BrandMark />
          <p className="mt-1 text-[12.5px] font-semibold text-[var(--c-primary-deep)]">{f.tagline}</p>
          <p className="mt-4 max-w-sm text-[14px] leading-7 text-body">{footer.about}</p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {socials.map((s) => {
              const Icon = socialIcons[(s.icon as SocialIcon) ?? "globe"] ?? Globe;
              return (
                <SmartLink key={s.id} href={s.href} aria-label={s.label} className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-lg)] border border-[var(--c-line)] bg-white text-[var(--c-primary-deep)] transition-colors hover:bg-[var(--c-soft)]">
                  <Icon className="h-4.5 w-4.5" />
                </SmartLink>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-2">
          <NavList items={byLocation("footer_primary")} title="دسترسی سریع" />
        </div>
        <div className="lg:col-span-2">
          <NavList items={byLocation("footer_content")} title="صفحات و خدمات" />
        </div>
        <div className="lg:col-span-2">
          <nav aria-label={f.panelsTitle}>
            <p className="mb-4 text-[15px] font-extrabold text-ink">{f.panelsTitle}</p>
            <ul className="space-y-2">
              {sections.panels.items.map((p) => (
                <li key={p.slug}>
                  <SmartLink href={p.implemented ? "/pro" : `/panels/${p.slug}`} className="inline-flex min-h-8 items-center text-[14px] font-semibold text-body transition-colors hover:text-[var(--c-primary-deep)]">
                    {p.title}
                    {!p.implemented && <span className="mr-2 rounded-full bg-[#fdf1df] px-2 py-0.5 text-[11px] font-bold text-warn">به‌زودی</span>}
                  </SmartLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="lg:col-span-2">
          <nav aria-label="پشتیبانی و راهنما">
            <p className="mb-4 text-[15px] font-extrabold text-ink">پشتیبانی و راهنما</p>
            <ul className="space-y-2">
              {supportLinks.map((s) => (
                <li key={s.href}>
                  <SmartLink href={s.href} className="inline-flex min-h-8 items-center text-[14px] font-semibold text-body transition-colors hover:text-[var(--c-primary-deep)]">
                    {s.label}
                  </SmartLink>
                </li>
              ))}
            </ul>
          </nav>
          <ul className="mt-5 space-y-2 text-[13.5px] text-body">
            {footer.email && (
              <li>
                <a href={`mailto:${footer.email}`} className="inline-flex min-h-8 items-center gap-2 font-semibold text-[var(--c-primary-deep)]">
                  <Mail className="h-4 w-4" />
                  <span dir="ltr">{footer.email}</span>
                </a>
              </li>
            )}
            {contact.phone && (
              <li>
                <a href={`tel:${contact.phone.replace(/\s/g, "")}`} className="inline-flex min-h-8 items-center gap-2 font-semibold">
                  <Phone className="h-4 w-4 text-steel" />
                  <span dir="ltr">{contact.phone}</span>
                </a>
              </li>
            )}
            {contact.address && (
              <li className="flex items-start gap-2">
                <MapPin className="mt-1.5 h-4 w-4 shrink-0 text-steel" />
                <span>{contact.address}</span>
              </li>
            )}
            {contact.hours && (
              <li className="flex items-start gap-2">
                <Clock3 className="mt-1.5 h-4 w-4 shrink-0 text-steel" />
                <span>{contact.hours}</span>
              </li>
            )}
          </ul>
          {footer.showSupportButton && (
            <button type="button" onClick={() => setSupportOpen(true)} className="btn btn-secondary btn-sm mt-4">
              <MessageSquareText className="h-4 w-4" />
              ارسال پیام به پشتیبانی
            </button>
          )}
        </div>
      </div>

      <div className="relative z-[1] border-t border-[var(--c-line)]">
        <div className="container-x flex flex-col gap-3 py-6 text-[13px] text-body md:flex-row md:items-center md:justify-between">
          <p>{footer.copyright || "© آریاسازه — تمامی حقوق محفوظ است."}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" onClick={() => setDoc("privacy")} className="font-semibold hover:text-[var(--c-primary-deep)]">حریم خصوصی</button>
            <span className="text-[var(--c-line-strong)]">|</span>
            <button type="button" onClick={() => setDoc("terms")} className="font-semibold hover:text-[var(--c-primary-deep)]">قوانین و مقررات</button>
            <span className="text-[var(--c-line-strong)]">|</span>
            <Link to="/testimonials" className="font-semibold hover:text-[var(--c-primary-deep)]">نظرات کاربران</Link>
            {footer.showAdminLink && (
              <>
                <span className="text-[var(--c-line-strong)]">|</span>
                <Link to="/admin" className="font-semibold hover:text-[var(--c-primary-deep)]">ورود مدیران</Link>
              </>
            )}
          </div>
          {footer.disclaimer && <p className="text-[12px] text-fog md:max-w-xs md:text-left">{footer.disclaimer}</p>}
        </div>
      </div>

      <Modal open={Boolean(doc)} onClose={close} title={doc === "privacy" ? "حریم خصوصی" : doc === "terms" ? "قوانین و مقررات" : ""}>
        {doc && <p className="text-[14.5px] leading-8 text-body">{doc === "privacy" ? f.legal.privacy : f.legal.terms}</p>}
      </Modal>
      <SupportForm open={supportOpen} onClose={() => setSupportOpen(false)} />
    </footer>
  );
}
