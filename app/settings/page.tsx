"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, ClipboardList, History, Info, Receipt, type LucideIcon } from "lucide-react";
import { CourseSettingsCard } from "@/components/course-settings-card";
import { AuditLogSection } from "@/components/settings/audit-log-section";
import { CompanyBentoSection } from "@/components/settings/company-bento-section";
import { CourseTypesConfig } from "@/components/course-types-config";
import { CourseTypeGroupsCard } from "@/components/course-type-groups-card";
import { BillingSettingsSection } from "@/components/settings/billing-settings-section";
import { StudioAdminPermissionsCard } from "@/components/studio-admin-permissions-card";
import { StudiosSection } from "@/components/settings/studios-section";
import { CompanyExportCard } from "@/components/settings/company-export-card";
import { CompanyLegalCard } from "@/components/settings/company-legal-card";
import { useIsPlatformAdmin } from "@/hooks/useRoles";
import { useAuthStore } from "@/store/authStore";
import { useMyCompany } from "@/hooks/useCompanyAdmins";
import { useStudios } from "@/hooks/useStudios";
import { useStudioAdminPermissions } from "@/hooks/useStudioAdminPermissions";
import { useBillingSettings } from "@/hooks/useCreditNotes";
import { fillTemplate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { coordinationOffered } from "@/lib/coordinators";
import { t } from "@/i18n";

type Section = "company" | "studios" | "courses" | "billing" | "log";

// Alte Links (?tab=… und zusammengelegte ?section=…-Ziele) weiter auflösen.
const legacyTabs: Record<string, string> = {
  config: "courseTypes",
  billing: "billing",
  appearance: "company",
};

function SettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, isLoading: sessionLoading } = useAuthStore();
  const { data: company, isLoading: companyLoading } = useMyCompany();
  const { data: isPlatformAdmin, isLoading: platformLoading } = useIsPlatformAdmin();
  const { data: studios } = useStudios(company?.id ?? "");
  const { data: permissions } = useStudioAdminPermissions(company?.id);
  const { data: billingSettings } = useBillingSettings(company?.id);

  const isCoordinator = company?.role === "coordinator";
  const sections: { key: Section; label: string; Icon: LucideIcon }[] = isCoordinator
    ? [
        { key: "studios", label: t.settingsNav.studios, Icon: Building2 },
        { key: "courses", label: t.settingsNav.courses, Icon: ClipboardList },
      ]
    : [
        { key: "company", label: t.settingsNav.company, Icon: Building2 },
        { key: "courses", label: t.settingsNav.courses, Icon: ClipboardList },
        { key: "billing", label: t.settingsNav.billing, Icon: Receipt },
        { key: "log", label: t.settingsNav.log, Icon: History },
      ];

  const tabParam = searchParams.get("tab");
  const rawRequested = searchParams.get("section") ?? (tabParam ? legacyTabs[tabParam] : null);
  const mappedRequested: Section | null =
    rawRequested === "courseTypes"
      ? "courses"
      : rawRequested === "privacy"
        ? "company"
        : rawRequested === "studios" || rawRequested === "permissions"
        ? isCoordinator
          ? "studios"
          : "company"
        : (rawRequested as Section | null);
  const active = sections.find((s) => s.key === mappedRequested)?.key ?? sections[0].key;

  useEffect(() => {
    if (tabParam === "platform") router.replace("/platform-settings");
  }, [tabParam, router]);

  useEffect(() => {
    if (!sessionLoading && !session) router.replace("/login");
  }, [sessionLoading, session, router]);

  // Bei Deep-Links auf zusammengelegte Unterabschnitte direkt zum Block scrollen.
  useEffect(() => {
    const anchorId =
      rawRequested === "studios"
        ? "studios"
        : rawRequested === "permissions"
          ? "permissions"
          : rawRequested === "courseTypes"
            ? "course-types"
            : rawRequested === "privacy"
              ? "company-export"
              : null;
    if (!anchorId) return;
    const el = document.getElementById(anchorId);
    if (el) el.scrollIntoView({ block: "start" });
  }, [rawRequested, company?.id]);

  // Einstellungen sind Company-Konfiguration. Plattform-Admins ohne Company → Plattform-Übersicht,
  // alle anderen ohne Company-Rolle → Profil.
  const noAccess = !companyLoading && !platformLoading && !company;
  // Buchhaltung hat keine Company-Einstellungen → zurück zur Abrechnung.
  const isBookkeeper = company?.role === "bookkeeper";
  useEffect(() => {
    if (!sessionLoading && session && noAccess) {
      router.replace(isPlatformAdmin ? "/companies" : "/profile");
    } else if (!sessionLoading && session && isBookkeeper) {
      router.replace("/billing");
    }
  }, [sessionLoading, session, noAccess, isBookkeeper, isPlatformAdmin, router]);

  if (sessionLoading || !session || companyLoading || platformLoading || noAccess || !company || isBookkeeper) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-muted-foreground">{t.common.loading}</p>
      </div>
    );
  }

  const courseTypesMode = !isCoordinator
    ? "admin"
    : (permissions?.course_types ?? "approval") === "denied"
      ? "readOnly"
      : "studioAdmin";

  const showPermissions = studios === undefined || coordinationOffered(studios.length);

  return (
    <div className="flex w-full max-w-[1480px] flex-1 flex-col gap-5 px-4 py-6 sm:px-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.settings.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {fillTemplate(t.settingsNav.subtitle, { company: company.name })}
          </p>
        </div>

        <nav
          aria-label={t.settingsNav.label}
          className="flex max-w-full min-w-0 gap-0.5 self-start overflow-x-auto rounded-[10px] border border-border bg-muted p-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {sections.map(({ key, label, Icon }) => {
            const selected = active === key;
            return (
              <button
                key={key}
                type="button"
                aria-current={selected ? "page" : undefined}
                data-unsaved-guard={!selected ? "" : undefined}
                onClick={() => router.replace(`/settings?section=${key}`, { scroll: false })}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors",
                  selected
                    ? "bg-card text-foreground shadow-sm ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" strokeWidth={1.8} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        {active === "company" && (
          <>
            {/* Dreispaltig ab xl: Firmendaten (2 Spalten) links, Studios und Datenexport rechts. */}
            <div className="grid items-start gap-6 xl:grid-cols-3">
              <div className="min-w-0 xl:col-span-2">
                <CompanyBentoSection company={company} canEdit={billingSettings?.can_edit ?? true} />
              </div>
              <div className="flex min-w-0 flex-col gap-6">
                <div id="studios" className="scroll-mt-6">
                  <StudiosSection compact />
                </div>
                <CompanyExportCard companyId={company.id} companyName={company.name} stacked />
                <CompanyLegalCard
                  companyId={company.id}
                  companyName={company.name}
                  canAccept={company.role === "company_admin"}
                  showContracts={company.role === "company_admin"}
                  canManageContracts={Boolean(isPlatformAdmin)}
                />
              </div>
            </div>
            {showPermissions && (
              <section id="permissions" className="scroll-mt-6 rounded-xl border border-border bg-card p-5 sm:p-6">
                <StudioAdminPermissionsCard companyId={company.id} canEdit={!isCoordinator} />
              </section>
            )}
          </>
        )}

        {active === "studios" && (
          <>
            <div id="studios" className="scroll-mt-6">
              <StudiosSection />
            </div>
            {isCoordinator && (
              <p className="text-sm text-muted-foreground">{t.settingsNav.studiosReadOnly}</p>
            )}
            <section id="permissions" className="scroll-mt-6 rounded-xl border border-border bg-card p-5 sm:p-6">
              <StudioAdminPermissionsCard companyId={company.id} canEdit={false} />
            </section>
          </>
        )}

        {active === "courses" && (
          <>
            {isCoordinator && (
              <div className="flex items-start gap-2.5 rounded-xl border border-border bg-accent/50 px-4 py-3 text-sm text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                <p>{t.settings.coordinatorReadOnly}</p>
              </div>
            )}
            <CourseSettingsCard companyId={company.id} canEdit={!isCoordinator} />
            <div id="course-types" className="scroll-mt-6">
              <CourseTypesConfig
                companyId={company.id}
                studios={studios ?? []}
                mode={courseTypesMode}
              />
            </div>
            <div id="course-type-groups" className="scroll-mt-6">
              <CourseTypeGroupsCard companyId={company.id} canEdit={courseTypesMode === "admin"} />
            </div>
          </>
        )}

        {active === "billing" && (
          <>
            <BillingSettingsSection company={company} />
          </>
        )}

        {active === "log" && <AuditLogSection companyId={company.id} companyName={company.name} />}

      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-8">
          <p className="text-muted-foreground">{t.common.loading}</p>
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
