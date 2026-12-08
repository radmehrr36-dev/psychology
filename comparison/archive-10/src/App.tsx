import type { ReactNode } from "react";
import { Navigate, Route, Routes, BrowserRouter } from "react-router-dom";
import { Header } from "./components/Header";
import { SkyBackground } from "./components/SkyBackground";
import { Footer } from "./components/Footer";
import { AuthProvider } from "./lib/auth";
import { SiteDataProvider } from "./lib/siteData";
import { DesignTokensProvider } from "./lib/tokens";
import { LandingProvider } from "./lib/landing";
import { NavigationProvider } from "./lib/navigation";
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
import { ClientCarePage } from "./care/ClientCarePage";
import { ClientPathPage } from "./care/ClientPathPage";
import { AdminApp } from "./admin/AdminApp";
import { NotificationProvider } from "./lib/notify";
import { UserHomePage } from "./account/UserHome";
import { ProfilePage } from "./account/ProfilePage";
import { DossierPage } from "./dossier/DossierPage";
import { GrowthPathPage } from "./growth/GrowthPathPage";
import { Messenger } from "./messaging/Messenger";
import { SessionsCenter } from "./sessions/SessionsCenter";
import { AssistantPage } from "./assistant/AssistantPage";
import { ProAssistantPage } from "./pro/ProAssistant";
import { PanelShell, type PanelVariant } from "./panels/PanelShell";
import { SupportHubPage, SupportTicketPage } from "./support/SupportHub";
import { SupportDeskPage } from "./support/SupportDesk";
import { ActivityPage, PathDetailPage, PlanPage } from "./improvement/UserImprovement";
import { ProgressPage } from "./improvement/ProgressPage";
import type { AccountKind } from "./lib/types";
import { HomePage } from "./pages/HomePage";
import { TestsPage } from "./pages/TestsPage";
import { AiPage } from "./pages/AiPage";
import { AboutPage } from "./pages/AboutPage";
import { PanelPage, ServicesPage } from "./pages/ServicesPage";
import { TestimonialsPage } from "./pages/TestimonialsPage";
import { MagazinesPage } from "./pages/MagazinesPage";
import { LibraryPage } from "./pages/LibraryPage";

function PublicShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="sky-internal relative min-h-screen overflow-x-clip font-sans text-ink">
      <SkyBackground variant="subtle" />
      <Header solid />
      <main className={`relative z-[1] mx-auto px-4 pb-24 pt-28 sm:px-6 md:pt-32 ${wide ? "max-w-[80rem]" : "max-w-5xl"}`}>{children}</main>
      <Footer />
    </div>
  );
}

/** قالب صفحات حساب (ورود/ثبت‌نام/OTP/بازیابی) */
function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="sky-auth relative min-h-screen overflow-x-clip font-sans text-ink">
      <SkyBackground variant="subtle" />
      <Header solid />
      <main className="relative z-[1] mx-auto max-w-6xl px-4 pb-20 pt-28 sm:px-6 md:pt-36">{children}</main>
    </div>
  );
}

/** قالب پنل‌ها (کاربر / روانشناس / متخصص پشتیبان) با محافظ ورود و نوع حساب */
function Panel({ children, variant = "auto", kinds }: { children: ReactNode; variant?: PanelVariant | "auto"; kinds?: AccountKind[] }) {
  return (
    <RequireAuth kinds={kinds}>
      <PanelShell variant={variant}>{children}</PanelShell>
    </RequireAuth>
  );
}

function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--c-bg)] px-5 text-center">
      <p className="text-[17px] font-extrabold text-ink">صفحه یافت نشد</p>
      <a href="/" className="btn btn-primary">بازگشت به خانه</a>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <DesignTokensProvider>
        <SiteDataProvider>
          <LandingProvider>
            <NavigationProvider>
              <BrowserRouter>
                <NotificationProvider>
                <Routes>
                  <Route path="/" element={<HomePage />} />

                  {/* حساب‌ها */}
                  <Route path="/login" element={<AuthShell><LoginPage /></AuthShell>} />
                  <Route path="/register" element={<AuthShell><RegisterPage /></AuthShell>} />
                  <Route path="/verify" element={<AuthShell><VerifyPage /></AuthShell>} />
                  <Route path="/forgot-password" element={<AuthShell><ForgotPasswordPage /></AuthShell>} />
                  <Route path="/reset-password" element={<AuthShell><ResetPasswordPage /></AuthShell>} />

                  {/* پنل کاربر — داشبورد کامل + بخش‌های تخصصی (مسیرهای قدیمی حفظ شده‌اند) */}
                  <Route path="/account" element={<Panel variant="user" kinds={["user"]}><UserHomePage /></Panel>} />
                  <Route path="/account/classic" element={<Panel variant="user" kinds={["user"]}><UserDashboardPage /></Panel>} />
                  <Route path="/account/profile" element={<Panel><ProfilePage /></Panel>} />
                  <Route path="/account/settings-classic" element={<Panel><AccountPage /></Panel>} />
                  <Route path="/account/dossier" element={<Panel variant="user" kinds={["user"]}><DossierPage /></Panel>} />
                  <Route path="/account/growth" element={<Panel variant="user" kinds={["user"]}><GrowthPathPage /></Panel>} />
                  <Route path="/account/sessions" element={<Panel variant="user" kinds={["user"]}><SessionsCenter mode="user" /></Panel>} />
                  <Route path="/account/messages" element={<Panel variant="user" kinds={["user"]}><Messenger mode="user" /></Panel>} />
                  <Route path="/account/assistant" element={<Panel variant="user" kinds={["user"]}><AssistantPage /></Panel>} />
                  <Route path="/account/progress" element={<Panel kinds={["user"]}><ProgressPage /></Panel>} />
                  <Route path="/account/paths/:pathId" element={<Panel kinds={["user"]}><PathDetailPage /></Panel>} />
                  <Route path="/account/plans/:planId" element={<Panel kinds={["user"]}><PlanPage /></Panel>} />
                  <Route path="/account/plans/:planId/activities/:activityId" element={<Panel kinds={["user"]}><ActivityPage /></Panel>} />
                  <Route path="/account/counselor" element={<Panel variant="user" kinds={["user"]}><ClientCarePage /></Panel>} />
                  <Route path="/account/counselor/paths/:pathId" element={<Panel variant="user" kinds={["user"]}><ClientPathPage /></Panel>} />
                  <Route path="/dashboard" element={<Navigate to="/account" replace />} />
                  <Route path="/pro" element={<Panel variant="pro" kinds={["psychologist"]}><ProDashboardPage /></Panel>} />
                  <Route path="/pro/clients" element={<Panel variant="pro" kinds={["psychologist"]}><ProClientsPage /></Panel>} />
                  <Route path="/pro/clients/:relationshipId" element={<Panel variant="pro" kinds={["psychologist"]}><ProClientDossierPage /></Panel>} />
                  <Route path="/pro/clients/:relationshipId/paths/:pathId" element={<Panel variant="pro" kinds={["psychologist"]}><ProPathBuilderPage /></Panel>} />
                  <Route path="/pro/schedule" element={<Panel variant="pro" kinds={["psychologist"]}><ProSchedulePage /></Panel>} />
                  <Route path="/pro/sessions" element={<Panel variant="pro" kinds={["psychologist"]}><SessionsCenter mode="pro" /></Panel>} />
                  <Route path="/pro/messages" element={<Panel variant="pro" kinds={["psychologist"]}><Messenger mode="pro" /></Panel>} />
                  <Route path="/pro/messages-classic" element={<Panel variant="pro" kinds={["psychologist"]}><ProMessagesPage /></Panel>} />
                  <Route path="/pro/assistant" element={<Panel variant="pro" kinds={["psychologist"]}><ProAssistantPage /></Panel>} />
                  <Route path="/pro/profile" element={<Panel variant="pro" kinds={["psychologist"]}><ProProfilePage /></Panel>} />
                  <Route path="/pro/apply" element={<Panel><ProApplyPage /></Panel>} />
                  <Route path="/desk" element={<Panel variant="desk" kinds={["support_specialist"]}><SupportDeskPage /></Panel>} />

                  {/* پشتیبانی: دستیار هوشمند + تیکت‌های دوطرفه */}
                  <Route path="/support" element={<Panel><SupportHubPage /></Panel>} />
                  <Route path="/support/:id" element={<Panel><SupportTicketPage /></Panel>} />

                  {/* آزمون‌ها: فهرست → جزئیات → اجرا → نتیجه */}
                  <Route path="/tests" element={<PublicShell wide><TestsPage /></PublicShell>} />
                  <Route path="/tests/:slug" element={<PublicShell wide><TestDetailPage /></PublicShell>} />
                  <Route path="/tests/:slug/take" element={<PublicShell><RequireAuth><TestTakePage /></RequireAuth></PublicShell>} />
                  <Route path="/tests/:slug/result/:attemptId" element={<PublicShell><RequireAuth><TestResultPage /></RequireAuth></PublicShell>} />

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
                </NotificationProvider>
              </BrowserRouter>
            </NavigationProvider>
          </LandingProvider>
        </SiteDataProvider>
      </DesignTokensProvider>
    </AuthProvider>
  );
}
