"use client";

import { PlatformInvoiceList } from "@/components/platform-invoices/invoice-list";
import { useMyCompany } from "@/hooks/useCompanyAdmins";
import { canReadCompanyBilling } from "@/lib/billingAccess";
import { useCompanyPlatformInvoices, useCorrectionRequests } from "@/hooks/usePlatformInvoices";
import { InvoicedMonthNotice } from "@/components/platform-invoices/invoiced-month-notice";
import { SepaMandateCard } from "@/components/platform-invoices/sepa-mandate-card";
import { t } from "@/i18n/de";

const L = t.platformInvoices;

/** Company-Admins (später auch Buchhaltung): Rechnungen von class-y an die eigene Company. */
export default function CompanyInvoicesPage() {
  const { data: company } = useMyCompany();
  const canRead = !!company && canReadCompanyBilling(company.role);
  const { data: invoices, isLoading, isError } = useCompanyPlatformInvoices(canRead ? company?.id : undefined);
  const { data: requests } = useCorrectionRequests(company?.id, canRead);
  const isAdmin = company?.role === "company_admin";
  const hasActive = (invoices ?? []).some((i) => i.kind === "invoice" && i.status !== "cancelled");

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">{L.companyTitle}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{L.companySubtitle}</p>
      </div>
      {canRead && company && (
        <SepaMandateCard companyId={company.id} companyName={company.legal_name ?? company.name} canEdit={isAdmin} />
      )}
      <section className="rounded-xl border border-border bg-card p-5 sm:p-6">
        {!canRead ? (
          <p className="text-sm text-muted-foreground">{L.noAccess}</p>
        ) : isLoading ? (
          <p className="text-sm text-muted-foreground">{t.common.loading}</p>
        ) : isError ? (
          <p className="text-sm text-destructive">{L.errors.generic}</p>
        ) : (
          <div className="space-y-4">
            {hasActive && <InvoicedMonthNotice general />}
            <PlatformInvoiceList invoices={invoices ?? []} canRequest={isAdmin} requests={requests ?? []} />
          </div>
        )}
      </section>
    </div>
  );
}
