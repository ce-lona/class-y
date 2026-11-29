"use client";

import { PlatformInvoiceList } from "@/components/platform-invoices/invoice-list";
import { InvoicedMonthNotice } from "@/components/platform-invoices/invoiced-month-notice";
import { SepaMandateCard } from "@/components/platform-invoices/sepa-mandate-card";
import { useCompanyPlatformInvoices, useCorrectionRequests } from "@/hooks/usePlatformInvoices";
import type { ManagedCompany } from "@/lib/companyAdmins";
import { canReadCompanyBilling } from "@/lib/billingAccess";
import { t } from "@/i18n";

const L = t.platformInvoices;

/** Abrechnung › class-y-Rechnungen: Rechnungen von class-y an die eigene Company, SEPA-Mandat. */
export function CompanyInvoicesPanel({ company }: { company: ManagedCompany }) {
  const canRead = canReadCompanyBilling(company.role);
  const { data: invoices, isLoading, isError } = useCompanyPlatformInvoices(canRead ? company.id : undefined);
  const { data: requests } = useCorrectionRequests(company.id, canRead);
  const isAdmin = company.role === "company_admin";
  const hasActive = (invoices ?? []).some((i) => i.kind === "invoice" && i.status !== "cancelled");

  return (
    <div className="flex flex-col gap-5">
      {canRead && (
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
