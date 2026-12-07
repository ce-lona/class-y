"use client";

import { useEffect, useState } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, CircleHelp } from "lucide-react";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/logo";
import { Sidebar } from "@/components/app-shell/sidebar";
import { TrainerBottomBar } from "@/components/app-shell/trainer-bottom-bar";
import { LogCourseSheet } from "@/components/log-course-sheet";
import { UserMenu } from "@/components/app-shell/user-menu";
import { ProfileAvatarLink } from "@/components/app-shell/profile-avatar-link";
import { CompanyBadge } from "@/components/app-shell/company-badge";
import { PLATFORM_PATHS, companyTier, isPlatformOnlyPath } from "@/components/app-shell/company-switcher";
import { useAuthStore } from "@/store/authStore";
import { useSidebarStore } from "@/store/sidebarStore";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useResetOnPersonSwitch, useViewSession } from "@/hooks/useViewAs";
import { MobileHeaderActionsContext } from "@/components/app-shell/mobile-header-actions";
import { ViewAsBar } from "@/components/app-shell/view-as-bar";
import { ReadOnlyHint } from "@/components/app-shell/read-only-hint";
import { CompanyLegalBanner } from "@/components/legal/company-legal-banner";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { NotificationToaster } from "@/components/notifications/notification-toaster";
import { t } from "@/i18n";

const standalonePrefixes = [
  "/login",
  "/forgot-password",
  "/reset-password",
  "/change-email",
  "/email-confirmed",
  "/auth",
  "/impressum",
  "/datenschutz",
  "/agb",
  "/avv",
];

/**
 * Seitentitel in der mobilen Kopfzeile der Trainer:innen (statt H1 und Erklärsatz auf der Seite).
 * Unbekannte Seiten zeigen das Logo. Erst beim Rendern lesen (Sprache).
 */
function mobileTitle(pathname: string): string | null {
  if (pathname === "/home") return t.trainerHome.navStart;
  if (pathname === "/courses") return t.shell.bottomCourses;
  if (pathname.startsWith("/courses/schedule")) return t.trainer.navSchedule;
  if (pathname.startsWith("/courses/billing")) return t.billing.title;
  if (pathname.startsWith("/profile")) return t.profilePage.title;
  if (pathname.startsWith("/help")) return t.help.nav;
  return null;
}
/** Seiten, die auch auf dem Handy für Admins mit Vereinbarung gedacht sind (kein Desktop-Hinweis). */
const TRAINER_PATHS = ["/home", "/courses", "/profile", "/help"];

/** Kontextleiste für Plattform-Admins ab 20 Companies: „Du bist in X · Zur Plattform“. */
function ContextBar() {
  const pathname = usePathname() ?? "";
  const { hasPlatformRole, viewingPerson, myCompanies, myCompany } = useWorkspace();
  if (!hasPlatformRole || viewingPerson || !myCompany || companyTier(myCompanies.length) < 3) return null;
  if (PLATFORM_PATHS.some((p) => pathname.startsWith(p))) return null;
  return (
    <div
      data-testid="context-bar"
      className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-accent px-5 py-2 text-sm sm:px-8"
    >
      <CompanyBadge id={myCompany.id} name={myCompany.name} className="size-[22px] rounded-md text-[10px]" />
      <span>
        {t.shell.contextIn} <b>{myCompany.name}</b>
      </span>
      <span className="flex-1" />
      <Link href="/companies" className="font-semibold text-primary hover:underline">
        {t.shell.toPlatform}
      </Link>
    </div>
  );
}

/**
 * App-Rahmen nach dem Login: Sidebar (248 px, einklappbar auf 64 px, unter 900 px automatisch
 * eingeklappt) und Inhalt. Trainer:innen bekommen mobil statt der Sidebar eine Bottom-Bar.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const [headerActions, setHeaderActions] = useState<HTMLElement | null>(null);
  const session = useAuthStore((s) => s.session);
  const { showTrainerArea, showTrainerSection, hasNoRole, viewingPerson } = useWorkspace();
  const manualCollapsed = useSidebarStore((s) => s.collapsed);
  const toggle = useSidebarStore((s) => s.toggle);
  const narrow = useMediaQuery("(max-width: 899px)");
  const { hasPlatformRole } = useWorkspace();
  const { data: viewSession } = useViewSession(hasPlatformRole);
  useResetOnPersonSwitch(hasPlatformRole ? viewSession?.viewed_user_id : null);
  // „Als Person ansehen“: Plattform-Seiten gehören nicht zur Sicht der Person. Die Startseite
  // leitet zur Startseite der angesehenen Person weiter.
  const blockedPlatformPage = viewingPerson && isPlatformOnlyPath(pathname);
  useEffect(() => {
    if (blockedPlatformPage) router.replace("/");
  }, [blockedPlatformPage, router]);

  if (!session || standalonePrefixes.some((p) => pathname.startsWith(p))) {
    return <>{children}</>;
  }

  // Admin/Plattform mit eigener Vereinbarung: auf dem Handy wie Trainer:innen (Bottom-Bar),
  // die Admin-Ansicht gibt es dort nur mit Hinweis auf den Desktop.
  const mobileTrainer = showTrainerArea || showTrainerSection;
  const trainerLike = mobileTrainer || hasNoRole;
  const title = mobileTitle(pathname);
  const onHelp = pathname.startsWith("/help");
  const onTrainerPage = TRAINER_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const collapsed = manualCollapsed || narrow;

  return (
    <div className="flex min-h-dvh w-full flex-1">
      <Sidebar
        collapsed={collapsed}
        canToggle={!narrow}
        onToggle={toggle}
        className={trainerLike ? "max-md:hidden" : undefined}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        {trainerLike && (
          <header
            data-testid="mobile-header"
            className="sticky top-0 z-20 flex h-12 items-center gap-1 border-b border-border bg-sidebar pr-2 pl-4 md:hidden"
          >
            {onHelp ? (
              <button
                type="button"
                onClick={() => router.back()}
                aria-label={t.common.back}
                className="-ml-2 grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
              >
                <ChevronLeft className="size-5" />
              </button>
            ) : null}
            {title ? (
              <h1 data-testid="mobile-title" className="min-w-0 truncate font-heading text-lg font-extrabold tracking-tight">
                {title}
              </h1>
            ) : (
              <Link href="/" className="text-xl" aria-label={t.common.appName}>
                <Logo aria-hidden="true" />
              </Link>
            )}
            <span className="flex-1" />
            <span ref={setHeaderActions} className="flex items-center gap-1 empty:hidden" />
            {mobileTrainer && <NotificationBell />}
            {!onHelp && (
              <Link
                href="/help"
                aria-label={t.shell.help}
                className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
              >
                <CircleHelp className="size-[18px]" />
              </Link>
            )}
            {/* Mit Bottom-Bar: Avatar öffnet das Profil (Darstellung, Sprache, Abmelden); ohne (noch keine Rolle) bleibt das Menü. */}
            {mobileTrainer ? <ProfileAvatarLink /> : <UserMenu roleLabel={t.nav.roleTrainer} collapsed compact />}
          </header>
        )}
        {showTrainerSection && !onTrainerPage && (
          <div
            data-testid="admin-on-desktop"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-accent px-4 py-2 text-sm md:hidden"
          >
            <span className="min-w-0 flex-1">{t.shell.adminOnDesktopPage}</span>
            <Link href="/courses" className="font-semibold text-primary hover:underline">
              {t.shell.toMyCourses}
            </Link>
          </div>
        )}
        <ContextBar />
        <ViewAsBar />
        <CompanyLegalBanner />
        <main className="flex min-w-0 flex-1 flex-col" data-readonly={viewSession ? "" : undefined}>
          {viewSession && (
            <ReadOnlyHint message={viewSession.viewed_user_id ? t.viewAs.blockedPerson : t.viewAs.blocked} />
          )}
          <MobileHeaderActionsContext.Provider value={headerActions}>
            {blockedPlatformPage ? (
              <div className="flex flex-1 items-center justify-center p-8">
                <p className="text-muted-foreground">{t.common.loading}</p>
              </div>
            ) : (
              children
            )}
          </MobileHeaderActionsContext.Provider>
        </main>
      </div>
      {mobileTrainer && <TrainerBottomBar />}
      {mobileTrainer && !viewingPerson && <LogCourseSheet />}
      {/* Hinweise zu neuen Benachrichtigungen; Toasts (z. B. „Rückgängig“) auch ohne Vereinbarung. */}
      <NotificationToaster listen={mobileTrainer && !viewingPerson} />
    </div>
  );
}
