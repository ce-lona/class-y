"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BillingDocumentsBoard } from "@/components/billing/billing-documents-board";
import { BillingPayrollCard, BillingPayrollGroups } from "@/components/billing/billing-payroll";
import { BillingTransferCard } from "@/components/billing/billing-transfer-card";
import { BillingTabs, type BillingTab } from "@/components/billing-tabs";
import { MonthPicker } from "@/components/month-picker";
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
  const { month, ready, pickerProps } = useBillingMonth(company);

  // Zähler an den Tabs: was beim Erstellen neu oder korrigiert würde.
  const { data: settings } = useBillingSettings(readOnly ? undefined : company.id);
  const { data: permissions } = useStudioAdminPermissions(isAdmin || readOnly ? undefined : company.id);
  const canIssue = !readOnly && (isAdmin || permissions?.billing === "allowed");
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.billing.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {tab !== "invoices" && ready && <MonthPicker {...pickerProps} />}
          <BillingTabs
            value={tab}
            showInvoices={canReadAll}
            counts={{
              freelancer: pending("credit_note"),
              employees: statements ? pending("statement") : 0,
            }}
            onChange={(next) =>
              router.replace(next === "freelancer" ? "/billing" : `/billing?tab=${next}`, { scroll: false })
            }
          />
        </div>
      </div>
      {tab === "invoices" ? (
        <CompanyInvoicesPanel company={company} />
      ) : !ready ? null : tab === "freelancer" ? (
        <BillingDocumentsBoard
          company={company}
          month={month}
          kind="credit_note"
          aside={canReadAll ? <BillingTransferCard company={company} month={month} /> : null}
        />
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
    </div>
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
