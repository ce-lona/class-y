"use client";

import { PlatformPage } from "@/components/platform/platform-page";
import { PlatformInvoiceIssuerCard } from "@/components/platform-invoices/issuer-card";
import { PlatformInvoiceList } from "@/components/platform-invoices/invoice-list";
import { PlatformInvoiceOverviewPanel } from "@/components/platform-invoices/overview-panel";
import { SepaMandatesPanel } from "@/components/platform-invoices/sepa-mandates-panel";
import { useAllPlatformInvoices } from "@/hooks/usePlatformInvoices";
import { t } from "@/i18n/de";

const L = t.platformInvoices;

export default function PlatformInvoicesPage() {
  const { data: invoices, isLoading } = useAllPlatformInvoices();

  return (
    <PlatformPage title={L.platformTitle} subtitle={L.platformSubtitle}>
      <div className="flex flex-col gap-6">
        <PlatformInvoiceOverviewPanel />
        <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6">
          <h2 className="font-heading text-lg font-bold">{L.allInvoices}</h2>
          {isLoading ? (
            <p className="text-sm text-muted-foreground">{t.common.loading}</p>
          ) : (
            <PlatformInvoiceList invoices={invoices ?? []} manage showCompany />
          )}
        </section>
        <SepaMandatesPanel />
        <PlatformInvoiceIssuerCard />
      </div>
    </PlatformPage>
  );
}
