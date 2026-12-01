"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BillingDocumentsBoard } from "@/components/billing/billing-documents-board";
import { BillingFreelancerBoard } from "@/components/billing/billing-freelancer-board";
import { BillingPayrollCard, BillingPayrollGroups } from "@/components/billing/billing-payroll";
import { BillingTabs, type BillingTab } from "@/components/billing-tabs";
import { MonthPicker } from "@/components/month-picker";
import { ListHeader, ListPage } from "@/components/list-page";
import { CompanyInvoicesPanel } from "@/components/platform-invoices/company-invoices-panel";
import { useBillingMonth } from "@/hooks/useBillingMonth";
import { useMyCompany } from "@/hooks/useCompanyAdmins";
import { useBillingPreview, useBillingSettings } from "@/hooks/useCreditNotes";
import { useStudioAdminPermissions } from "@/hooks/useStudioAdminPermissions";
import { canReadCompanyBilling, isBillingReadOnly } from "@/lib/billingAccess";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { t } from "@/i18n";

const TABS: BillingTab[] = ["freelancer", "employees", "invoices"];
/** Alte Links (vor der Umstellung) landen im passenden neuen Tab. */
const LEGACY: Record<string, BillingTab> = {
  documents: "freelancer",
  payment: "freelancer",
  export: "freelancer",
  payroll: "employees",
};

function BillingContent({ company }: { company: ManagedCompany }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Überweisung, Lohnliste und Nutzungsgebühren: Company-Admins und Buchhaltung.
  const canReadAll = canReadCompanyBilling(company.role);
  const readOnly = isBillingReadOnly(company.role);
  const isAdmin = company.role === "company_admin";
  const raw = searchParams.get("tab");
  const requested = raw ? ((LEGACY[raw] ?? raw) as BillingTab) : null;
  const tab: BillingTab =
    requested && TABS.includes(requested) && (canReadAll || requested !== "invoices") ? requested : "freelancer";
  // Zähler an den Tabs: was beim Erstellen neu oder korrigiert würde.
  const { data: settings } = useBillingSettings(readOnly ? undefined : company.id);
  const { data: permissions } = useStudioAdminPermissions(isAdmin || readOnly ? undefined : company.id);
  const canIssue = !readOnly && (isAdmin || permissions?.billing === "allowed");
  // Rechte der Kurskoordination laden noch: Standardmonat wartet.
  const canPreview = readOnly ? false : isAdmin ? true : permissions ? canIssue : undefined;

  // Monat: ?month=YYYY-MM hat Vorrang, sonst der neueste Monat mit offenen Punkten.
  const rawMonth = searchParams.get("month");
  const requestedMonth = rawMonth && /^\d{4}-\d{2}$/.test(rawMonth) ? `${rawMonth}-01` : null;
  const { month, ready, pickerProps } = useBillingMonth(company, {
    requested: requestedMonth,
    canPreview,
    onPick: (m) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("month", m.slice(0, 7));
      router.replace(`/billing?${params.toString()}`, { scroll: false });
    },
  });
  const preview = useBillingPreview({
    companyId: company.id,
    month,
    enabled: !!settings && canIssue && ready,
  });
  const pending = (kind: string) =>
    (preview.data ?? []).filter((r) => r.kind === kind && r.skip_reasons.length === 0 && r.change !== "unchanged")
      .length;
  // Ohne Leserecht auf die Einstellungen (Buchhaltung) zeigt der Tab Angestellte die Nachweise immer.
  const statements = settings ? settings.employee_statements : true;

  const subtitle =
    tab === "invoices"
      ? t.billingPage.subtitle.usage
      : tab === "employees"
        ? statements
          ? t.billingPage.subtitle.employees
          : t.billingPage.subtitle.employeesPayrollOnly
        : t.billingPage.subtitle.freelancer;

  return (
    <ListPage width={tab === "freelancer" ? 1600 : 1120}>
      <ListHeader
        title={t.billing.title}
        subtitle={subtitle}
        actions={
          <>
            {tab !== "invoices" && ready && <MonthPicker {...pickerProps} />}
            <BillingTabs
              value={tab}
              showInvoices={canReadAll}
              counts={{
                freelancer: pending("credit_note"),
                employees: statements ? pending("statement") : 0,
              }}
              onChange={(next) => {
                const params = new URLSearchParams();
                if (next !== "freelancer") params.set("tab", next);
                if (searchParams.get("month")) params.set("month", searchParams.get("month")!);
                const query = params.toString();
                router.replace(query ? `/billing?${query}` : "/billing", { scroll: false });
              }}
            />
          </>
        }
      />
      {tab === "invoices" ? (
        <CompanyInvoicesPanel company={company} />
      ) : !ready ? null : tab === "freelancer" ? (
        <BillingFreelancerBoard key={month} company={company} month={month} />
      ) : statements ? (
        <BillingDocumentsBoard
          company={company}
          month={month}
          kind="statement"
          aside={canReadAll ? <BillingPayrollCard company={company} month={month} statements /> : null}
        />
      ) : canReadAll ? (
        <div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.35fr)]">
          <BillingPayrollGroups company={company} month={month} />
          <div className="lg:col-span-2 xl:col-span-1">
            <BillingPayrollCard company={company} month={month} showList={false} />
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t.billingPage.payroll.empty}</p>
      )}
    </ListPage>
  );
}

function BillingPageInner() {
  const { data: company } = useMyCompany();
  if (!company) return null;
  return <BillingContent company={company} />;
}

export default function BillingPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>}>
      <BillingPageInner />
    </Suspense>
  );
}
