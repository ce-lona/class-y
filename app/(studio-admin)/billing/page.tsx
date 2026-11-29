"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BillingExportPanel } from "@/components/billing-export-panel";
import { BillingDocumentsPanel } from "@/components/billing-documents-panel";
import { BillingPaymentPanel } from "@/components/billing-payment-panel";
import { BillingPayrollPanel } from "@/components/billing-payroll-panel";
import { BillingTabs, type BillingTab } from "@/components/billing-tabs";
import { CompanyInvoicesPanel } from "@/components/platform-invoices/company-invoices-panel";
import { useMyCompany } from "@/hooks/useCompanyAdmins";
import { canReadCompanyBilling } from "@/lib/billingAccess";
import { t } from "@/i18n";

const TABS: BillingTab[] = ["documents", "payment", "payroll", "export", "invoices"];
const ADMIN_TABS: BillingTab[] = ["payment", "payroll", "invoices"];

function BillingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: company } = useMyCompany();
  if (!company) return null;

  // Überweisung, Lohnliste und class-y-Rechnungen: Company-Admins und Buchhaltung (can_read_company_billing).
  const canReadAll = canReadCompanyBilling(company.role);
  const requested = searchParams.get("tab") as BillingTab | null;
  const tab: BillingTab =
    requested && TABS.includes(requested) && (canReadAll || !ADMIN_TABS.includes(requested))
      ? requested
      : "documents";

  const tabs = (
    <BillingTabs
      value={tab}
      showAdminTabs={canReadAll}
      onChange={(next) =>
        router.replace(next === "documents" ? "/billing" : `/billing?tab=${next}`, { scroll: false })
      }
    />
  );

  if (tab === "export") {
    return (
      <BillingExportPanel
        scope="company"
        companyId={company.id}
        companyName={company.name}
        extraControls={tabs}
      />
    );
  }

  const subtitle =
    tab === "payment"
      ? t.billingBlocks.payment.subtitle
      : tab === "payroll"
        ? t.billingBlocks.payroll.subtitle
        : tab === "invoices"
          ? t.platformInvoices.companySubtitle
          : t.creditNotes.subtitleAdmin;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">{t.billing.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {tabs}
      </div>
      {tab === "payment" ? (
        <BillingPaymentPanel company={company} />
      ) : tab === "payroll" ? (
        <BillingPayrollPanel company={company} />
      ) : tab === "invoices" ? (
        <CompanyInvoicesPanel company={company} />
      ) : (
        <BillingDocumentsPanel company={company} />
      )}
    </div>
  );
}

export default function BillingPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">{t.common.loading}</p>}>
      <BillingContent />
    </Suspense>
  );
}
