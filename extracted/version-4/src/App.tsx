import type { ReactNode } from "react";
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Header } from "./components/Header";
import { SkyBackground } from "./components/SkyBackground";
import { Footer } from "./components/Footer";
import { AuthProvider } from "./lib/auth";
import { SiteDataProvider } from "./lib/siteData";
import { DesignTokensProvider } from "./lib/tokens";
import { LandingProvider } from "./lib/landing";
import { NavigationProvider } from "./lib/navigation";
import { I18nProvider } from "./lib/i18n";
import { NotificationProvider } from "./lib/notify";
import { UpdatePrompt } from "./lib/pwa";
import { ScrollManager } from "./lib/scroll";
import type { AccountKind } from "./lib/types";
import { ForgotPasswordPage, LoginPage, RegisterPage, RequireAuth, ResetPasswordPage, VerifyPage } from "./site/AuthPages";
import { TestDetailPage, TestResultPage, TestTakePage } from "./site/TestPages";
import { PublicArticleView, PublicBooksPage, PublicPageView, PublicPsychologistsPage, PublicArticlesPage, PublicBookView, PublicMagazineView } from "./site/PublicContent";
import { AccountPage, UserDashboardPage } from "./site/UserDashboard";
import { ProApplyPage } from "./site/ProPanel";
import { ProDashboardPage } from "./pro/ProDashboard";
import { ProClientsPage } from "./pro/ProClients";
import { ProClientDossierPage } from "./pro/ProClientDossier";
import { ProPathBuilderPage } from "./pro/ProPathBuilder";
import { ProSchedulePage } from "./pro/ProSchedule";
import { ProMessagesPage } from "./pro/ProMessages";
import { ProProfilePage } from "./pro/ProProfilePage";
import { ProAssistantPage } from "./pro/ProAssistant";
import { ClientCarePage } from "./care/ClientCarePage";
import { ClientPathPage } from "./care/ClientPathPage";
import { AdminApp } from "./admin/AdminApp";
import { PanelShell, type PanelVariant } from "./panels/PanelShell";
import { SupportHubPage, SupportTicketPage } from "./support/SupportHub";
import { SupportDeskPage } from "./support/SupportDesk";
import { ActivityPage, PathDetailPage, PlanPage } from "./improvement/UserImprovement";
import { ProgressPage } from "./improvement/ProgressPage";
import { UserHomePage } from "./account/UserHome";
import { ProfilePage } from "./account/ProfilePage";
import { DossierPage } from "./dossier/DossierPage";
import { GrowthPathPage } from "./growth/GrowthPathPage";
import { PathBuilderPage } from "./growth/PathBuilderPage";
import { AiInterpretationPage } from "./interpretation/AiInterpretationPage";
import { Messenger } from "./messaging/Messenger";
import { SessionsCenter } from "./sessions/SessionsCenter";
import { AssistantProvider } from "./assistant/AssistantProvider";
import { AssistantDock } from "./assistant/AssistantDock";
import { MobileTabBar } from "./layout/MobileTabBar";
import { PageTransition } from "./design/ui";
import { OnboardingTour } from "./onboarding/OnboardingTour";
import { AssistantPage } from "./assistant/AssistantPage";
import { HomePage } from "./pages/HomePage";
import { TestsPage } from "./pages/TestsPage";
import { AiPage } from "./pages/AiPage";
import { AboutPage } from "./pages/AboutPage";
import { PanelPage, ServicesPage } from "./pages/ServicesPage";
import { TestimonialsPage } from "./pages/TestimonialsPage";
import { MagazinesPage } from "./pages/MagazinesPage";
import { LibraryPage } from "./pages/LibraryPage";

function PublicShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { pathname } = useLocation();
  return (
    <div className="sky-internal relative min-h-screen overflow-x-clip font-sans text-ink">
      <SkyBackground variant="subtle" />
      <Header solid />
      <main className={`relative z-[1] mx-auto px-4 pb-24 pt-28 sm:px-6 md:pt-32 ${wide ? "max-w-[80rem]" : "max-w-5xl"}`}>
        <PageTransition routeKey={pathname}>{children}</PageTransition>
      </main>
      <Footer />
    </div>
  );
}

/** قالب صفحات حساب (ورود/ثبت‌نام/OTP/بازیابی) */
function AuthShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <div className="sky-auth relative min-h-screen overflow-x-clip font-sans text-ink">
      <SkyBackground variant="subtle" />
      <Header solid />
      <main className="relative z-[1] mx-auto max-w-6xl px-4 pb-20 pt-28 sm:px-6 md:pt-36">
        <PageTransition routeKey={pathname}>{children}</PageTransition>
      </main>
    </div>
  );
}

/**
 * Layout Route پنل‌ها: محافظ ورود/نوع حساب + قالب مشترک. چون قالب یک‌بار بالای مسیرهای فرزند قرار می‌گیرد،
 * جابه‌جایی بین صفحات یک پنل، سایدبار و نوار پایین را دوباره نمی‌سازد.
 */
function PanelLayout({ variant = "auto", kinds }: { variant?: PanelVariant | "auto"; kinds?: AccountKind[] }) {
  return (
    <RequireAuth kinds={kinds}>
      <PanelShell variant={variant}>
        <Outlet />
      </PanelShell>
    </RequireAuth>
  );
}

function NotFound() {
  return (
    <div className="sky-internal relative flex min-h-screen flex-col items-center justify-center gap-4 px-5 text-center">
      <SkyBackground variant="subtle" />
      <div className="ds-card relative z-[1] px-8 py-10">
        <p className="text-[19px] font-extrabold text-ink">صفحه یافت نشد</p>
        <p className="mt-1.5 text-[14px] text-body">نشانی واردشده در آریاسازه وجود ندارد.</p>
        <Link to="/" className="ds-btn ds-btn--primary mt-5">بازگشت به خانه</Link>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <I18nProvider>
    <AuthProvider>
      <DesignTokensProvider>
        <SiteDataProvider>
          <LandingProvider>
            <NavigationProvider>
              <BrowserRouter>
                <ScrollManager />
                <NotificationProvider>
                  {/* دستیار بالاتر از Routes: تغییر صفحه مکالمه و اتصال Live را از بین نمی‌برد */}
                  <AssistantProvider>
                    <Routes>
                      <Route path="/" element={<HomePage />} />

                      {/* حساب‌ها */}
                      <Route path="/login" element={<AuthShell><LoginPage /></AuthShell>} />
                      <Route path="/register" element={<AuthShell><RegisterPage /></AuthShell>} />
                      <Route path="/verify" element={<AuthShell><VerifyPage /></AuthShell>} />
                      <Route path="/forgot-password" element={<AuthShell><ForgotPasswordPage /></AuthShell>} />
                      <Route path="/reset-password" element={<AuthShell><ResetPasswordPage /></AuthShell>} />
                      <Route path="/dashboard" element={<Navigate to="/account" replace />} />

                      {/* پنل کاربر */}
                      <Route element={<PanelLayout variant="user" kinds={["user"]} />}>
                        <Route path="/account" element={<UserHomePage />} />
                        <Route path="/account/classic" element={<UserDashboardPage />} />
                        <Route path="/account/dossier" element={<DossierPage />} />
                        <Route path="/account/growth" element={<GrowthPathPage />} />
                        <Route path="/account/growth/builder" element={<PathBuilderPage />} />
                        <Route path="/account/sessions" element={<SessionsCenter mode="user" />} />
                        <Route path="/account/messages" element={<Messenger mode="user" />} />
                        <Route path="/account/assistant" element={<AssistantPage />} />
                        <Route path="/account/progress" element={<ProgressPage />} />
                        <Route path="/account/paths/:pathId" element={<PathDetailPage />} />
                        <Route path="/account/plans/:planId" element={<PlanPage />} />
                        <Route path="/account/plans/:planId/activities/:activityId" element={<ActivityPage />} />
                        <Route path="/account/counselor" element={<ClientCarePage />} />
                        <Route path="/account/counselor/paths/:pathId" element={<ClientPathPage />} />
                      </Route>

                      {/* صفحات مشترک بین نقش‌ها (قالب بر اساس نوع حساب انتخاب می‌شود) */}
                      <Route element={<PanelLayout variant="auto" />}>
                        <Route path="/account/profile" element={<ProfilePage />} />
                        <Route path="/account/settings-classic" element={<AccountPage />} />
                        <Route path="/pro/apply" element={<ProApplyPage />} />
                        <Route path="/support" element={<SupportHubPage />} />
                        <Route path="/support/:id" element={<SupportTicketPage />} />
                      </Route>

                      {/* پنل روان‌شناس و متخصص */}
                      <Route element={<PanelLayout variant="pro" kinds={["psychologist"]} />}>
                        <Route path="/pro" element={<ProDashboardPage />} />
                        <Route path="/pro/clients" element={<ProClientsPage />} />
                        <Route path="/pro/clients/:relationshipId" element={<ProClientDossierPage />} />
                        <Route path="/pro/clients/:relationshipId/paths/:pathId" element={<ProPathBuilderPage />} />
                        <Route path="/pro/schedule" element={<ProSchedulePage />} />
                        <Route path="/pro/sessions" element={<SessionsCenter mode="pro" />} />
                        <Route path="/pro/messages" element={<Messenger mode="pro" />} />
                        <Route path="/pro/messages-classic" element={<ProMessagesPage />} />
                        <Route path="/pro/assistant" element={<ProAssistantPage />} />
                        <Route path="/pro/profile" element={<ProProfilePage />} />
                      </Route>

                      {/* پنل پشتیبانی */}
                      <Route element={<PanelLayout variant="desk" kinds={["support_specialist"]} />}>
                        <Route path="/desk" element={<SupportDeskPage />} />
                      </Route>

                      {/* آزمون‌ها: فهرست → جزئیات → اجرا → نتیجه‌ی استاندارد → تفسیر AI */}
                      <Route path="/tests" element={<PublicShell wide><TestsPage /></PublicShell>} />
                      <Route path="/tests/:slug" element={<PublicShell wide><TestDetailPage /></PublicShell>} />
                      <Route path="/tests/:slug/take" element={<PublicShell><RequireAuth><TestTakePage /></RequireAuth></PublicShell>} />
                      <Route path="/tests/:slug/result/:attemptId" element={<PublicShell><RequireAuth><TestResultPage /></RequireAuth></PublicShell>} />
                      <Route path="/tests/:slug/result/:attemptId/ai" element={<PublicShell><RequireAuth><AiInterpretationPage /></RequireAuth></PublicShell>} />

                      {/* صفحات عمومی مستقل */}
                      <Route path="/articles" element={<PublicShell wide><PublicArticlesPage /></PublicShell>} />
                      <Route path="/articles/:slug" element={<PublicShell><PublicArticleView /></PublicShell>} />
                      <Route path="/magazines" element={<PublicShell wide><MagazinesPage /></PublicShell>} />
                      <Route path="/magazines/:slug" element={<PublicShell><PublicMagazineView /></PublicShell>} />
                      <Route path="/books/:slug" element={<PublicShell><PublicBookView /></PublicShell>} />
                      <Route path="/books" element={<PublicShell wide><PublicBooksPage /></PublicShell>} />
                      <Route path="/library" element={<PublicShell wide><LibraryPage /></PublicShell>} />
                      <Route path="/psychologists" element={<PublicShell wide><PublicPsychologistsPage /></PublicShell>} />
                      <Route path="/p/:slug" element={<PublicShell><PublicPageView /></PublicShell>} />
                      <Route path="/ai" element={<PublicShell wide><AiPage /></PublicShell>} />
                      <Route path="/about" element={<PublicShell><AboutPage /></PublicShell>} />
                      <Route path="/services" element={<PublicShell wide><ServicesPage /></PublicShell>} />
                      <Route path="/panels/:slug" element={<PublicShell><PanelPage /></PublicShell>} />
                      <Route path="/testimonials" element={<PublicShell wide><TestimonialsPage /></PublicShell>} />

                      {/* مدیریت: مسیر در ناوبری عمومی نیست و دسترسی با نقش سمت سرور (RLS/RPC) کنترل می‌شود */}
                      <Route path="/admin/*" element={<AdminApp />} />
                      <Route path="*" element={<NotFound />} />
                    </Routes>
                    <MobileTabBar />
                    <AssistantDock />
                    <OnboardingTour />
                    <UpdatePrompt />
                  </AssistantProvider>
                </NotificationProvider>
              </BrowserRouter>
            </NavigationProvider>
          </LandingProvider>
        </SiteDataProvider>
      </DesignTokensProvider>
    </AuthProvider>
    </I18nProvider>
  );
}
