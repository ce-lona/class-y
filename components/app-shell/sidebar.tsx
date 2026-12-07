"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarCheck,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  Building2,
  FileText,
  Home,
  Inbox,
  Layers,
  List,
  PanelLeft,
  Plus,
  Receipt,
  SlidersHorizontal,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/logo";
import { NotificationBell } from "@/components/notifications/notification-bell";
import {
  CompanySwitcher,
  PLATFORM_PATHS,
  companyTier,
} from "@/components/app-shell/company-switcher";
import { UserMenu } from "@/components/app-shell/user-menu";
import { LegalLinks } from "@/components/legal-links";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useStudioFilter } from "@/hooks/useStudioFilter";
import { useCompanyContracts, useMyContracts } from "@/hooks/useContracts";
import { useCompanyEmploymentTypeRequests } from "@/hooks/useEmploymentType";
import { useContractBillingOptions } from "@/hooks/useBillingRules";
import { latestContracts, nextStep } from "@/lib/contractWorkflow";
import { countContractsNeedingAction } from "@/components/profile/profile-parts";
import { useCourseReviews } from "@/hooks/useCourseReviews";
import { useCompanySubstitutionReports, useMySubstitutionReports } from "@/hooks/useSubstitutionReports";
import { reportPartyId } from "@/lib/substitutionReports";
import { useActingUserId } from "@/hooks/useViewAs";
import { useSupportInboxCounts } from "@/hooks/useSupport";
import { useCorrectionRequests } from "@/hooks/usePlatformInvoices";
import { useBillingPendingCount } from "@/hooks/useCreditNotes";
import { summarizeBillingPending } from "@/lib/creditNotes";
import { ALL_STUDIOS } from "@/store/studioFilterStore";
import { useLogCourseStore } from "@/store/logCourseStore";
import { useSidebarStore } from "@/store/sidebarStore";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Weitere Pfade, bei denen der Eintrag aktiv ist. */
  also?: string[];
  exact?: boolean;
  /** Pfad-Präfixe, unter denen der Eintrag ebenfalls aktiv ist (z. B. Detailseiten). */
  prefixes?: string[];
  count?: number;
  /** Tooltip beim Darüberfahren, z. B. Aufschlüsselung des Zählers. */
  hint?: string;
  /** Farbe des Zählers: rot (Standard) oder amber für „zu prüfen“. */
  countTone?: "warning";
  /** Auch für die Buchhaltung sichtbar (sonst nur Admins/Studio-Admins). */
  bookkeeper?: boolean;
}

export function isActive(pathname: string, item: Pick<NavItem, "href" | "also" | "exact" | "prefixes">) {
  const paths = [item.href, ...(item.also ?? [])];
  return (
    paths.some((p) => (item.exact ? pathname === p : pathname === p || pathname.startsWith(`${p}/`))) ||
    (item.prefixes ?? []).some((p) => pathname.startsWith(p))
  );
}

function NavLink({
  item,
  pathname,
  collapsed,
}: {
  item: NavItem;
  pathname: string;
  collapsed: boolean;
}) {
  const active = isActive(pathname, item);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      data-tour={item.href}
      title={collapsed ? item.label : item.count ? item.hint : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[14.5px] font-semibold transition-colors",
        active
          ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_3px_0_0_var(--sidebar-primary)] [&>svg]:text-sidebar-primary"
          : "text-foreground/75 hover:bg-muted hover:text-foreground",
        collapsed && "justify-center px-0",
      )}
    >
      <Icon className="size-[18px] shrink-0" strokeWidth={1.8} />
      {!collapsed && <span className="truncate">{item.label}</span>}
      {!collapsed && !!item.count && (
        <span
          data-testid={`nav-count-${item.href.split("/").pop()}`}
          className={cn(
            "ml-auto rounded-full px-1.5 text-xs leading-[19px] font-bold",
            item.countTone === "warning" ? "bg-count-bg text-count" : "bg-destructive-bg text-destructive",
          )}
        >
          {item.count}
        </span>
      )}
      {collapsed && <span className="sr-only">{item.label}</span>}
    </Link>
  );
}

/**
 * Abschnitts-Überschrift (Plattform, Firmenrolle, Trainer:in). Mit `id` klappt ein Klick den
 * Abschnitt ein; in der schmalen Sidebar nur eine Trennlinie, dann sind alle Einträge sichtbar.
 */
function Section({
  label,
  collapsed,
  id,
  first,
  children,
}: {
  label: string;
  collapsed: boolean;
  id: string;
  first?: boolean;
  children: React.ReactNode;
}) {
  const closed = useSidebarStore((s) => s.closedSections.includes(id));
  const toggleSection = useSidebarStore((s) => s.toggleSection);
  if (collapsed) {
    return (
      <>
        {!first && <div className="my-2 border-t border-border" />}
        {children}
      </>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => toggleSection(id)}
        aria-expanded={!closed}
        aria-label={fillTemplate(t.shell.sectionToggle, { label })}
        data-testid={`nav-section-${id}`}
        className={cn(
          "flex w-full items-center gap-1.5 rounded-md px-2.5 pb-1.5 text-left text-xs font-bold text-muted-foreground hover:text-foreground",
          first ? "pt-1" : "pt-3.5",
        )}
      >
        <span className="truncate">{label}</span>
        <ChevronDown
          className={cn("ml-auto size-3.5 shrink-0 transition-transform", closed && "-rotate-90")}
        />
      </button>
      {!closed && children}
    </>
  );
}

function StudioFilterSelect() {
  const { studios, studioId, setStudioId, isAll } = useStudioFilter();
  const { isCoordinator } = useWorkspace();
  // Nur mit mehr als einem Studio; bei einem Studio gäbe es nichts zu wählen.
  if (studios.length < 2) return null;
  return (
    <select
      aria-label={t.studioFilter.label}
      data-testid="studio-filter"
      value={isAll ? ALL_STUDIOS : studioId}
      onChange={(e) => setStudioId(e.target.value)}
      className="mt-1.5 h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <option value={ALL_STUDIOS}>
        {isCoordinator ? t.studioFilter.myStudios : t.studioFilter.allStudios}
      </option>
      {studios.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  );
}

export function useAdminNavItems(): NavItem[] {
  const { myCompany, isCoordinator, isBookkeeper } = useWorkspace();
  const { data: contracts } = useCompanyContracts(
    myCompany && !isCoordinator && !isBookkeeper ? myCompany.id : undefined,
  );
  const { queryStudioId } = useStudioFilter();
  // Personal: so viele Personen wie in der Card „Zu prüfen“ der Personal-Seite (components/team-groups.tsx):
  // jüngste Vereinbarung je Person mit nächstem Schritt „todo“ oder „wait“, im gewählten Studio.
  const peopleCompanyId = myCompany && !isCoordinator && !isBookkeeper ? myCompany.id : undefined;
  const { data: employmentRequests } = useCompanyEmploymentTypeRequests(peopleCompanyId);
  const { data: billingOptions } = useContractBillingOptions(peopleCompanyId);
  const requestContracts = new Set((employmentRequests ?? []).map((r) => r.contract_id));
  const supplierByContract = new Map((billingOptions ?? []).map((o) => [o.contract_id, o.supplier_number]));
  const pending = [...latestContracts(contracts ?? []).values()].filter((c) => {
    const ids = c.studio_ids ?? [];
    if (queryStudioId && ids.length > 0 && !ids.includes(queryStudioId)) return false;
    const { group } = nextStep(c, {
      isFullAdmin: true,
      canEditEmployment: true,
      hasRequest: requestContracts.has(c.id),
      supplierMissing: supplierByContract.has(c.id) && !supplierByContract.get(c.id)?.trim(),
    });
    return group === "todo" || group === "wait";
  }).length;
  const { data: pendingReviews } = useCourseReviews(
    myCompany && !isBookkeeper ? myCompany.id : undefined,
    "pending",
  );
  // Kurse: Prüfliste plus Vertretungsmeldungen, über die das Studio entscheidet.
  const { data: substReports } = useCompanySubstitutionReports(
    myCompany && !isBookkeeper ? myCompany.id : undefined,
    queryStudioId,
  );
  const reviewCount =
    (pendingReviews ?? []).filter((r) => !queryStudioId || r.studio_id === queryStudioId).length +
    (substReports ?? []).filter((r) => r.status === "pending_studio").length;
  // Abrechnung: Belege, die in der Firma zu erstellen oder zu prüfen sind (Zählregel in der
  // Migration 20261201220000_billing_pending_count.sql). Ohne Recht zum Erstellen bleibt es leer.
  const { data: pendingBilling } = useBillingPendingCount(myCompany && !isBookkeeper ? myCompany.id : undefined);
  const billingPending = summarizeBillingPending(pendingBilling);
  const P = t.shell.billingPending;
  const billingHint = [
    billingPending.new && (billingPending.new === 1 ? P.newOne : fillTemplate(P.newMany, { count: billingPending.new })),
    billingPending.changed &&
      (billingPending.changed === 1 ? P.changedOne : fillTemplate(P.changedMany, { count: billingPending.changed })),
    billingPending.request &&
      (billingPending.request === 1 ? P.requestOne : fillTemplate(P.requestMany, { count: billingPending.request })),
  ].filter(Boolean);
  const items: NavItem[] = [
    { href: "/overview", label: t.shell.overview, icon: Home },
    { href: "/monitoring", label: t.shell.courses, icon: List, count: reviewCount, countTone: "warning" },
    { href: "/plans", label: t.shell.plans, icon: CalendarDays },
    isCoordinator
      ? { href: "/trainers", label: t.shell.trainers, icon: Users }
      : { href: "/team", label: t.shell.team, icon: Users, also: ["/trainers"], count: pending, countTone: "warning" },
    // class-y-Rechnungen stehen unter Abrechnung › Nutzungsgebühren (/invoices leitet dorthin um).
    {
      href: "/billing",
      label: t.shell.billing,
      icon: Receipt,
      bookkeeper: true,
      also: ["/invoices"],
      count: billingPending.total,
      countTone: "warning",
      hint: [fillTemplate(P.title, { count: billingPending.total }), ...billingHint].join("\n"),
    },
  ];
  // Buchhaltung: nur Einträge mit bookkeeper-Flag (erlaubte Pfade: BOOKKEEPER_PATHS).
  return isBookkeeper ? items.filter((item) => item.bookkeeper) : items;
}

export const trainerNavItems: NavItem[] = [
  { href: "/home", label: t.shell.overview, icon: Home },
  {
    href: "/courses",
    label: t.shell.trainerMyCourses,
    icon: CalendarCheck,
    exact: true,
    also: ["/courses/schedule"],
  },
  { href: "/courses/billing", label: t.shell.trainerBilling, icon: Receipt },
  { href: "/profile", label: t.shell.trainerProfile, icon: User },
];

/** Trainer-Abschnitt für Admins/Plattform-Admins mit eigener aktiver Vereinbarung. */
function trainerSectionItems(readOnly = false): NavItem[] {
  const items: NavItem[] = [
    {
      href: "/courses",
      label: t.shell.trainerMyCourses,
      icon: CalendarCheck,
      exact: true,
      also: ["/courses/schedule"],
    },
    { href: "/courses/billing", label: t.shell.trainerMyBilling, icon: Receipt },
    { href: "/courses/log", label: t.shell.trainerLogCourse, icon: Plus },
  ];
  // „Als Person ansehen“ ist nur lesend: kein Kurs eintragen.
  return readOnly ? items.filter((item) => item.href !== "/courses/log") : items;
}

/** Trainer-Navigation mit Zähler am Profil, solange ein Angebot oder fehlende Stammdaten offen sind. */
export function useTrainerNavItems(): NavItem[] {
  const { data: myContracts } = useMyContracts();
  const open = countContractsNeedingAction(myContracts);
  // Meine Kurse: Vertretungsmeldungen, die ich bestätigen soll.
  const actingUserId = useActingUserId();
  const { data: reports } = useMySubstitutionReports();
  const toConfirm = (reports ?? []).filter(
    (r) => r.status === "pending_party" && !!actingUserId && reportPartyId(r) === actingUserId,
  ).length;
  return trainerNavItems.map((item) =>
    item.href === "/profile" && open > 0
      ? { ...item, count: open, countTone: "warning" as const }
      : item.href === "/courses" && toConfirm > 0
        ? { ...item, count: toConfirm, countTone: "warning" as const }
        : item,
  );
}

/** Plattform-Navigation; Support und Rechnungen zeigen offene Punkte als amber Zähler. */
function usePlatformNavItems(enabled: boolean): NavItem[] {
  const { data: supportCounts } = useSupportInboxCounts({ state: "open", search: "" }, enabled);
  const { data: corrections } = useCorrectionRequests(undefined, enabled);
  const openCorrections = (corrections ?? []).filter((r) => r.status === "open").length;
  const warn = (n: number | undefined) => (n ? { count: n, countTone: "warning" as const } : {});
  return [
    { href: "/companies", label: t.shell.platformOverview, icon: Layers, exact: true },
    // Firmenliste (Listen-Schema); Firmen-Detailseiten gehören dazu.
    { href: "/companies/list", label: t.listSchema.companies.title, icon: Building2, prefixes: ["/companies/"] },
    { href: "/support", label: t.shell.support, icon: Inbox, ...warn(supportCounts?.open) },
    { href: "/platform-invoices", label: t.platformInvoices.navPlatform, icon: FileText, ...warn(openCorrections) },
    {
      href: "/platform-settings",
      label: t.platformAdmin.settingsNav,
      icon: SlidersHorizontal,
      also: ["/platform-admins"],
    },
  ];
}

export function Sidebar({
  collapsed,
  canToggle,
  onToggle,
  className,
}: {
  collapsed: boolean;
  canToggle: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const pathname = usePathname() ?? "";
  const {
    hasAdminRole,
    hasPlatformRole,
    showTrainerArea,
    showTrainerSection,
    viewingPerson,
    hasNoRole,
    isCoordinator,
    isBookkeeper,
    myCompanies,
  } = useWorkspace();
  const adminItems = useAdminNavItems();
  // Bei „Als Person ansehen“ folgen alle Bereiche und die Rollen-Beschriftung der angesehenen
  // Person: kein Plattform-Abschnitt, auch wenn die eingeloggte Person Plattform-Admin ist.
  const platformLayout = hasPlatformRole && !viewingPerson;
  const platformItems = usePlatformNavItems(platformLayout);
  const trainerItems = useTrainerNavItems();
  const openLogCourse = useLogCourseStore((s) => s.setOpen);

  const tier3Platform = platformLayout && companyTier(myCompanies.length) === 3;
  const onPlatformPage = tier3Platform && PLATFORM_PATHS.some((p) => pathname.startsWith(p));
  const showCompanyItems = hasAdminRole && !onPlatformPage;
  const showCompanySection = hasAdminRole || onPlatformPage;
  // Überschriften pro Rolle, sobald jemand mehr als einen Bereich hat (Plattform immer).
  const sectioned =
    platformLayout || [showCompanySection, showTrainerSection].filter(Boolean).length > 1;
  const companySectionLabel = platformLayout
    ? t.shell.sectionCompany
    : isCoordinator
      ? t.nav.roleCoordinator
      : isBookkeeper
        ? t.nav.roleBookkeeper
        : t.nav.roleAdmin;

  const roleLabel = platformLayout
    ? t.nav.rolePlatform
    : hasAdminRole
      ? isCoordinator
        ? t.nav.roleCoordinator
        : isBookkeeper
          ? t.nav.roleBookkeeper
          : t.nav.roleAdmin
      : t.nav.roleTrainer;

  const companyNav = (
    <>
      <div className="mt-0.5 mb-1.5">
        <CompanySwitcher collapsed={collapsed} />
        {showCompanyItems && !collapsed && !isBookkeeper && <StudioFilterSelect />}
      </div>
      {showCompanyItems &&
        adminItems.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} collapsed={collapsed} />
        ))}
    </>
  );

  return (
    <aside
      className={cn(
        "sticky top-0 flex h-dvh shrink-0 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar px-3 py-3.5 text-sidebar-foreground transition-[width] duration-150",
        collapsed ? "w-16 px-2" : "w-[248px]",
        className,
      )}
    >
      <div
        className={cn(
          "flex items-center gap-2 px-2 pt-1 pb-3.5",
          collapsed && "flex-col gap-2 px-0",
        )}
      >
        <Link href="/" className="text-[22px]" aria-label={t.common.appName}>
          {collapsed ? <LogoMark className="text-primary" /> : <Logo aria-hidden="true" />}
        </Link>
        {/* Glocke für alle mit Vereinbarung (Benachrichtigungen gibt es nur für Trainer:innen). */}
        {(showTrainerArea || showTrainerSection) && (
          <NotificationBell className={cn(!collapsed && "ml-auto")} />
        )}
        {canToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? t.shell.expand : t.shell.collapse}
            title={collapsed ? t.shell.expand : t.shell.collapse}
            className={cn(
              "grid place-items-center rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground",
              !collapsed && !(showTrainerArea || showTrainerSection) && "ml-auto",
            )}
          >
            <PanelLeft className="size-4" />
          </button>
        )}
      </div>

      <nav aria-label={t.shell.mainNav} className="flex flex-col gap-0.5">
        {showTrainerArea && (
          <>
            {!viewingPerson && (
              <button
                type="button"
                onClick={() => openLogCourse(true)}
                data-tour="/courses/log"
                title={collapsed ? t.shell.trainerLogCourse : undefined}
                className={cn(
                  "mb-2 flex w-full items-center justify-center gap-2 rounded-[10px] bg-primary p-2.5 font-bold text-primary-foreground hover:bg-primary/90",
                  collapsed && "px-0",
                )}
              >
                <Plus className="size-[18px]" />
                {!collapsed && <span>{t.shell.trainerLogCourse}</span>}
                {collapsed && <span className="sr-only">{t.shell.trainerLogCourse}</span>}
              </button>
            )}
            {trainerItems.map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} collapsed={collapsed} />
            ))}
          </>
        )}

        {hasNoRole && (
          <NavLink item={trainerItems[2]} pathname={pathname} collapsed={collapsed} />
        )}

        {platformLayout && (
          <Section id="platform" label={t.shell.sectionPlatform} collapsed={collapsed} first>
            {platformItems.map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} collapsed={collapsed} />
            ))}
          </Section>
        )}

        {showCompanySection &&
          (sectioned ? (
            <Section
              id="company"
              label={companySectionLabel}
              collapsed={collapsed}
              first={!platformLayout}
            >
              {companyNav}
            </Section>
          ) : (
            companyNav
          ))}

        {showTrainerSection && (
          <Section id="trainer" label={t.shell.sectionTrainer} collapsed={collapsed}>
            {trainerSectionItems(viewingPerson).map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} collapsed={collapsed} />
            ))}
          </Section>
        )}
      </nav>

      <div className="min-h-3 flex-1" />

      <div className="flex flex-col gap-0.5">
        {showCompanyItems && !isBookkeeper && (
          <NavLink
            item={{
              href: "/settings",
              label: t.shell.settings,
              icon: SlidersHorizontal,
              also: ["/studios", "/privacy"],
            }}
            pathname={pathname}
            collapsed={collapsed}
          />
        )}
        <NavLink
          item={{ href: "/help", label: t.shell.help, icon: CircleHelp }}
          pathname={pathname}
          collapsed={collapsed}
        />
        <div className="mt-1 border-t border-border pt-1">
          <UserMenu roleLabel={roleLabel} collapsed={collapsed} />
          {!collapsed && (
            <LegalLinks className="gap-x-3 px-2 pt-2 text-[11px] text-muted-foreground" />
          )}
        </div>
      </div>
    </aside>
  );
}
